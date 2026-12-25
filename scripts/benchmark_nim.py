#!/usr/bin/env python3
"""Standalone CLI benchmark script for NVIDIA NIM hosted endpoints.

Supports benchmarking Thinking ON, Thinking OFF, or BOTH side-by-side to measure the
exact reasoning latency delta on identical prompts.

Reads NVIDIA_API_KEY from the environment (or a local .env file via python-dotenv).
Never prints or logs API keys.

Usage:
    python scripts/benchmark_nim.py --thinking both
    python scripts/benchmark_nim.py --models nvidia/nemotron-3.5-lightning-30b-a3b --thinking off
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from dataclasses import dataclass
from typing import Any

from dotenv import load_dotenv
from openai import APIStatusError, APITimeoutError, OpenAI, RateLimitError

NIM_BASE_URL = "https://integrate.api.nvidia.com/v1"

DEFAULT_MODELS = [
    "nvidia/nemotron-3.5-lightning-30b-a3b",
    "nvidia/nemotron-3.5-super-vl-120b-a12b",
    "nvidia/nemotron-3-ultra-550b-a55b",
]


@dataclass(frozen=True)
class BenchmarkPrompt:
    id: str
    title: str
    system: str
    user: str
    expect_json: bool = False


BENCHMARK_PROMPTS: list[BenchmarkPrompt] = [
    BenchmarkPrompt(
        id="json-tool",
        title="Strict JSON Tool Call",
        system=(
            "You are a deterministic router. Output ONLY raw valid JSON with no markdown "
            "fences and no extra commentary."
        ),
        user=(
            'Return ONLY a JSON object with keys "service", "action", "severity", and '
            '"params" for: "P1 alert on auth-api; inspect last 10m logs in us-east-1."'
        ),
        expect_json=True,
    ),
    BenchmarkPrompt(
        id="json-schema",
        title="Strict JSON Entity List",
        system="Output ONLY raw valid JSON array. No backticks, no prose.",
        user=(
            'Extract model tiers as a JSON array of objects with {"tier","latency","use_case"} '
            "from: Lightning handles fast routing; Super VL handles reasoning and coding; "
            "Ultra handles deep frontier reasoning."
        ),
        expect_json=True,
    ),
    BenchmarkPrompt(
        id="agent-plan",
        title="Agent Routing Plan",
        system="Be concise and structured. Use numbered steps.",
        user=(
            "Give a 4-step plan for an agent router that sends simple queries to a fast 30B "
            "model, escalates hard debugging to a 120B+ model, and falls back on HTTP 429."
        ),
    ),
    BenchmarkPrompt(
        id="code-refactor",
        title="Python Retry Snippet",
        system="Return concise, idiomatic Python code only.",
        user=(
            "Write a short async Python function using httpx that calls an OpenAI-compatible "
            "endpoint, reads Retry-After on HTTP 429, and never logs the Bearer token."
        ),
    ),
    BenchmarkPrompt(
        id="reasoning-short",
        title="Concurrency Math",
        system="Be precise and concise.",
        user=(
            "An API allows 40 requests/minute. A burst sends 5 concurrent requests every 4 "
            "seconds. When does the first 429 occur, and what steady-state interval avoids 429s?"
        ),
    ),
]


@dataclass
class PromptResult:
    model: str
    thinking: bool
    prompt_id: str
    ok: bool
    status: str
    finish_reason: str | None
    truncated: bool
    ttft_ms: float | None
    first_answer_ms: float | None
    total_time_s: float
    total_tokens: int
    tokens_per_sec: float
    json_valid: bool | None
    hit_429: bool
    note: str = ""


def _validate_strict_json(text: str) -> bool:
    stripped = text.strip()
    if not stripped or stripped.startswith("```"):
        return False
    try:
        parsed = json.loads(stripped)
        return isinstance(parsed, (dict, list))
    except ValueError:
        return False


def _create_stream_with_usage_fallback(client: OpenAI, kwargs: dict[str, Any]) -> Any:
    try:
        return client.chat.completions.create(**kwargs)
    except APIStatusError as exc:
        msg = str(exc).lower()
        if exc.status_code in (400, 422) and "stream_options" in kwargs and (
            "stream_options" in msg or "include_usage" in msg
        ):
            retry_kwargs = {k: v for k, v in kwargs.items() if k != "stream_options"}
            return client.chat.completions.create(**retry_kwargs)
        raise


def _run_single(
    client: OpenAI,
    model: str,
    prompt: BenchmarkPrompt,
    max_tokens: int,
    temperature: float,
    enable_thinking: bool,
) -> PromptResult:
    start = time.perf_counter()
    first_token_at: float | None = None
    first_answer_at: float | None = None
    content_parts: list[str] = []
    reasoning_chars = 0
    completion_tokens: int | None = None
    finish_reason: str | None = None

    try:
        create_kwargs: dict[str, Any] = {
            "model": model,
            "messages": [
                {"role": "system", "content": prompt.system},
                {"role": "user", "content": prompt.user},
            ],
            "max_tokens": max_tokens,
            "temperature": temperature,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        if not enable_thinking:
            create_kwargs["extra_body"] = {"chat_template_kwargs": {"enable_thinking": False}}

        stream = _create_stream_with_usage_fallback(client, create_kwargs)
        for chunk in stream:
            usage = getattr(chunk, "usage", None)
            if usage is not None and getattr(usage, "completion_tokens", None):
                completion_tokens = int(usage.completion_tokens)

            choices = getattr(chunk, "choices", None) or []
            if not choices:
                continue

            chunk_finish = getattr(choices[0], "finish_reason", None)
            if isinstance(chunk_finish, str) and chunk_finish:
                finish_reason = chunk_finish

            delta = getattr(choices[0], "delta", None)
            if delta is None:
                continue

            reasoning = getattr(delta, "reasoning_content", None) or getattr(delta, "reasoning", None)
            if isinstance(reasoning, str) and reasoning:
                if first_token_at is None:
                    first_token_at = time.perf_counter()
                reasoning_chars += len(reasoning)

            content = getattr(delta, "content", None)
            if isinstance(content, str) and content:
                now = time.perf_counter()
                if first_token_at is None:
                    first_token_at = now
                if first_answer_at is None:
                    first_answer_at = now
                content_parts.append(content)

        total_time_s = round(max(0.001, time.perf_counter() - start), 3)
        ttft_ms = round((first_token_at - start) * 1000, 1) if first_token_at is not None else None
        first_answer_ms = (
            round((first_answer_at - start) * 1000, 1) if first_answer_at is not None else None
        )
        full_content = "".join(content_parts)
        total_chars = len(full_content) + reasoning_chars
        total_tokens = (
            completion_tokens
            if completion_tokens and completion_tokens > 0
            else (max(1, round(total_chars / 4)) if total_chars > 0 else 0)
        )
        tps = round(total_tokens / total_time_s, 1) if total_tokens > 0 else 0.0
        json_valid = _validate_strict_json(full_content) if prompt.expect_json else None
        truncated = finish_reason == "length"

        return PromptResult(
            model=model,
            thinking=enable_thinking,
            prompt_id=prompt.id,
            ok=True,
            status="200 OK",
            finish_reason=finish_reason,
            truncated=truncated,
            ttft_ms=ttft_ms,
            first_answer_ms=first_answer_ms,
            total_time_s=total_time_s,
            total_tokens=total_tokens,
            tokens_per_sec=tps,
            json_valid=json_valid,
            hit_429=False,
        )
    except RateLimitError:
        total_time_s = round(max(0.001, time.perf_counter() - start), 3)
        return PromptResult(
            model=model,
            thinking=enable_thinking,
            prompt_id=prompt.id,
            ok=False,
            status="429 Rate Limit",
            finish_reason=None,
            truncated=False,
            ttft_ms=None,
            first_answer_ms=None,
            total_time_s=total_time_s,
            total_tokens=0,
            tokens_per_sec=0.0,
            json_valid=False if prompt.expect_json else None,
            hit_429=True,
            note="HTTP 429 Too Many Requests",
        )
    except APITimeoutError:
        total_time_s = round(max(0.001, time.perf_counter() - start), 3)
        return PromptResult(
            model=model,
            thinking=enable_thinking,
            prompt_id=prompt.id,
            ok=False,
            status="Timeout",
            finish_reason=None,
            truncated=False,
            ttft_ms=None,
            first_answer_ms=None,
            total_time_s=total_time_s,
            total_tokens=0,
            tokens_per_sec=0.0,
            json_valid=False if prompt.expect_json else None,
            hit_429=False,
            note="Request timed out",
        )
    except APIStatusError as exc:
        total_time_s = round(max(0.001, time.perf_counter() - start), 3)
        return PromptResult(
            model=model,
            thinking=enable_thinking,
            prompt_id=prompt.id,
            ok=False,
            status=f"HTTP {exc.status_code}",
            finish_reason=None,
            truncated=False,
            ttft_ms=None,
            first_answer_ms=None,
            total_time_s=total_time_s,
            total_tokens=0,
            tokens_per_sec=0.0,
            json_valid=False if prompt.expect_json else None,
            hit_429=exc.status_code == 429,
            note=f"API status error {exc.status_code}",
        )
    except Exception as exc:  # noqa: BLE001
        total_time_s = round(max(0.001, time.perf_counter() - start), 3)
        return PromptResult(
            model=model,
            thinking=enable_thinking,
            prompt_id=prompt.id,
            ok=False,
            status="Error",
            finish_reason=None,
            truncated=False,
            ttft_ms=None,
            first_answer_ms=None,
            total_time_s=total_time_s,
            total_tokens=0,
            tokens_per_sec=0.0,
            json_valid=False if prompt.expect_json else None,
            hit_429=False,
            note=type(exc).__name__,
        )


def _fmt_num(value: float | None, decimals: int = 1, suffix: str = "") -> str:
    if value is None:
        return "—"
    return f"{value:.{decimals}f}{suffix}"


def _avg(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def _print_markdown_tables(
    models: list[str],
    thinking_modes: list[bool],
    results: list[PromptResult],
    max_tokens: int,
    thinking_arg: str,
) -> None:
    print("\n## Summary Table\n")
    print(f"_Config: `max_tokens={max_tokens}`, `--thinking {thinking_arg}`_\n")
    print(
        "| Model | Thinking | Prompts OK | Avg TTFT (ms) | Avg First Ans (ms) | "
        "Avg Latency (s) | Est. tok/s | JSON Validity | Truncated | 429 Count |"
    )
    print("| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |")

    for model in models:
        for mode in thinking_modes:
            rows = [r for r in results if r.model == model and r.thinking == mode]
            ok_rows = [r for r in rows if r.ok]
            avg_ttft = _avg([r.ttft_ms for r in ok_rows if r.ttft_ms is not None])
            avg_first_ans = _avg(
                [r.first_answer_ms for r in ok_rows if r.first_answer_ms is not None]
            )
            avg_lat = _avg([r.total_time_s for r in ok_rows])
            avg_tps = _avg([r.tokens_per_sec for r in ok_rows if r.tokens_per_sec > 0])
            json_rows = [r for r in rows if r.json_valid is not None]
            json_pass = sum(1 for r in json_rows if r.json_valid)
            trunc_count = sum(1 for r in rows if r.truncated)
            count_429 = sum(1 for r in rows if r.hit_429)
            json_str = f"{json_pass}/{len(json_rows)}" if json_rows else "—"

            print(
                f"| `{model}` | {'ON' if mode else 'OFF'} | {len(ok_rows)}/{len(rows)} | "
                f"{_fmt_num(avg_ttft, 1)} | {_fmt_num(avg_first_ans, 1)} | "
                f"{_fmt_num(avg_lat, 2)} | {_fmt_num(avg_tps, 1)} | "
                f"{json_str} | {trunc_count} | {count_429} |"
            )

    if len(thinking_modes) == 2:
        print("\n## Thinking ON vs. OFF Delta\n")
        print(
            "| Model | Avg Latency (ON -> OFF) | Speedup | First Ans (ON -> OFF) | JSON (ON -> OFF) |"
        )
        print("| --- | :---: | :---: | :---: | :---: |")
        for model in models:
            on_rows = [r for r in results if r.model == model and r.thinking]
            off_rows = [r for r in results if r.model == model and not r.thinking]
            on_lat = _avg([r.total_time_s for r in on_rows if r.ok])
            off_lat = _avg([r.total_time_s for r in off_rows if r.ok])
            on_fa = _avg([r.first_answer_ms for r in on_rows if r.ok and r.first_answer_ms is not None])
            off_fa = _avg([r.first_answer_ms for r in off_rows if r.ok and r.first_answer_ms is not None])

            speedup = (
                f"{on_lat / off_lat:.2f}x faster"
                if on_lat is not None and off_lat is not None and off_lat > 0
                else "—"
            )
            on_j = [r for r in on_rows if r.json_valid is not None]
            off_j = [r for r in off_rows if r.json_valid is not None]
            on_j_str = f"{sum(1 for r in on_j if r.json_valid)}/{len(on_j)}" if on_j else "—"
            off_j_str = f"{sum(1 for r in off_j if r.json_valid)}/{len(off_j)}" if off_j else "—"

            print(
                f"| `{model}` | {_fmt_num(on_lat, 2, 's')} -> {_fmt_num(off_lat, 2, 's')} | "
                f"{speedup} | {_fmt_num(on_fa, 0, 'ms')} -> {_fmt_num(off_fa, 0, 'ms')} | "
                f"{on_j_str} -> {off_j_str} |"
            )

    print("\n## Per-Prompt Details\n")
    print(
        "| Model | Thinking | Prompt | Status | Finish | TTFT (ms) | First Ans (ms) | Latency (s) | tok/s | JSON |"
    )
    print("| --- | :---: | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |")
    for r in results:
        json_cell = "PASS" if r.json_valid is True else ("FAIL" if r.json_valid is False else "—")
        finish_cell = f"{r.finish_reason} (TRUNC)" if r.truncated else (r.finish_reason or "—")
        print(
            f"| `{r.model}` | {'ON' if r.thinking else 'OFF'} | {r.prompt_id} | {r.status} | "
            f"{finish_cell} | {_fmt_num(r.ttft_ms, 1)} | {_fmt_num(r.first_answer_ms, 1)} | "
            f"{_fmt_num(r.total_time_s, 2)} | {_fmt_num(r.tokens_per_sec, 1)} | {json_cell} |"
        )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Benchmark NVIDIA NIM hosted models and print a Markdown telemetry table.",
    )
    parser.add_argument(
        "--models",
        nargs="+",
        default=DEFAULT_MODELS,
        help="One or more NVIDIA NIM model IDs to benchmark.",
    )
    parser.add_argument(
        "--max-tokens",
        type=int,
        default=4096,
        help="Maximum completion tokens per prompt (default: 4096).",
    )
    parser.add_argument(
        "--thinking",
        choices=("on", "off", "both"),
        default="on",
        help="Thinking/reasoning mode: 'on', 'off' (chat_template_kwargs.enable_thinking=false), or 'both' for ON vs. OFF delta (default: on).",
    )
    parser.add_argument(
        "--temperature",
        type=float,
        default=0.2,
        help="Sampling temperature (default: 0.2).",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=90.0,
        help="Per-request timeout in seconds (default: 90.0).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    load_dotenv()
    args = parse_args(argv)

    api_key = os.environ.get("NVIDIA_API_KEY", "").strip()
    if not api_key:
        print(
            "Error: NVIDIA_API_KEY is not set. Export it in your environment or add it to a local .env file.",
            file=sys.stderr,
        )
        return 1

    thinking_modes: list[bool] = (
        [True, False] if args.thinking == "both" else [args.thinking == "on"]
    )

    print(
        f"Running {len(BENCHMARK_PROMPTS)} benchmark prompts across {len(args.models)} model(s) "
        f"against {NIM_BASE_URL} (max_tokens={args.max_tokens}, --thinking {args.thinking}, "
        "non-commercial prototyping endpoint).",
        file=sys.stderr,
    )

    client: Any = OpenAI(base_url=NIM_BASE_URL, api_key=api_key, timeout=args.timeout)
    results: list[PromptResult] = []

    for model in args.models:
        for mode in thinking_modes:
            mode_label = "ON" if mode else "OFF"
            print(f"Benchmarking {model} [Thinking: {mode_label}]...", file=sys.stderr)
            for prompt in BENCHMARK_PROMPTS:
                res = _run_single(
                    client=client,
                    model=model,
                    prompt=prompt,
                    max_tokens=args.max_tokens,
                    temperature=args.temperature,
                    enable_thinking=mode,
                )
                results.append(res)
                finish_note = f", finish={res.finish_reason}" if res.finish_reason else ""
                print(
                    f"  - {prompt.id}: {res.status} ({res.total_time_s:.2f}s{finish_note})",
                    file=sys.stderr,
                )

    _print_markdown_tables(
        models=args.models,
        thinking_modes=thinking_modes,
        results=results,
        max_tokens=args.max_tokens,
        thinking_arg=args.thinking,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
