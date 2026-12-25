from __future__ import annotations

import json
import time
import uuid
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any

import httpx
from fastapi import HTTPException

from .metrics import RunMetricRecord, SessionMetricsStore
from .schemas import ChatRequest, ErrorCode, ModelInfo, ModelsResponse, TruncationStage

NIM_BASE_URL = "https://integrate.api.nvidia.com/v1"
NIM_MODELS_URL = f"{NIM_BASE_URL}/models"
NIM_CHAT_URL = f"{NIM_BASE_URL}/chat/completions"

POOLED_LIMITS = httpx.Limits(
    max_connections=64,
    max_keepalive_connections=20,
    keepalive_expiry=60.0,
)
DEFAULT_TIMEOUT = httpx.Timeout(connect=10.0, read=120.0, write=30.0, pool=10.0)


def create_pooled_client() -> httpx.AsyncClient:
    """Create a shared keep-alive HTTPX client so TLS handshakes do not distort TTFT."""
    return httpx.AsyncClient(
        limits=POOLED_LIMITS,
        timeout=DEFAULT_TIMEOUT,
        follow_redirects=True,
    )


def generate_request_id() -> str:
    return f"req_{uuid.uuid4().hex[:10]}"


def build_chat_url(base_url: str) -> str:
    cleaned = base_url.strip().rstrip("/")
    if cleaned.endswith("/chat/completions"):
        return cleaned
    return f"{cleaned}/chat/completions"


def parse_retry_after(header_val: str | None) -> float | None:
    if not header_val:
        return None
    cleaned = header_val.strip()
    if not cleaned:
        return None
    try:
        seconds = float(cleaned)
        return round(max(0.0, seconds), 2)
    except ValueError:
        pass
    try:
        dt = parsedate_to_datetime(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        delta = (dt - datetime.now(timezone.utc)).total_seconds()
        return round(max(0.0, delta), 2)
    except (TypeError, ValueError, OverflowError):
        return None


def classify_error(status_code: int, message: str = "") -> ErrorCode:
    if status_code in (401, 403):
        return "AUTH_INVALID"
    if status_code == 429:
        return "RATE_LIMITED_429"
    if status_code in (408, 504):
        return "UPSTREAM_TIMEOUT"
    lowered = message.lower()
    if status_code in (404, 503):
        return "MODEL_UNAVAILABLE"
    if status_code == 400 and (
        ("model" in lowered and ("not found" in lowered or "does not exist" in lowered or "unavailable" in lowered))
    ):
        return "MODEL_UNAVAILABLE"
    return "UPSTREAM_ERROR"


def sanitize_error_message(raw_text: str, secrets: Sequence[str | None] = ()) -> str:
    message = raw_text.strip()
    if message:
        try:
            parsed = json.loads(message)
            if isinstance(parsed, dict):
                err = parsed.get("error")
                if isinstance(err, dict) and err.get("message"):
                    message = str(err["message"])
                elif isinstance(err, str) and err:
                    message = err
                elif parsed.get("detail"):
                    message = str(parsed["detail"])
                elif parsed.get("message"):
                    message = str(parsed["message"])
        except (ValueError, TypeError):
            pass

    for secret in secrets:
        if secret:
            trimmed = secret.strip()
            if len(trimmed) >= 4:
                message = message.replace(trimmed, "[REDACTED]")

    if len(message) > 400:
        message = message[:397] + "..."
    return message or "Upstream provider returned an error."


def format_sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _format_route_event(
    request_id: str,
    hop: int,
    stage: str,
    provider: str,
    provider_name: str,
    model: str,
    status: str,
    http_status: int | None = None,
    latency_ms: float | None = None,
    error_code: ErrorCode | None = None,
    retry_after: str | None = None,
    retry_after_seconds: float | None = None,
    detail: str = "",
) -> str:
    return format_sse(
        {
            "type": "route_event",
            "request_id": request_id,
            "hop": hop,
            "stage": stage,
            "provider": provider,
            "provider_name": provider_name,
            "model": model,
            "status": status,
            "http_status": http_status,
            "latency_ms": latency_ms,
            "error_code": error_code,
            "retry_after": retry_after,
            "retry_after_seconds": retry_after_seconds,
            "detail": detail,
        }
    )


@asynccontextmanager
async def _borrow_client(client: httpx.AsyncClient | None) -> AsyncIterator[httpx.AsyncClient]:
    if client is not None:
        yield client
    else:
        async with create_pooled_client() as managed:
            yield managed


async def fetch_nim_models(
    api_key: str,
    client: httpx.AsyncClient | None = None,
) -> ModelsResponse:
    cleaned_key = api_key.strip()
    if not cleaned_key:
        raise HTTPException(
            status_code=401,
            detail="Missing X-NIM-API-Key header. Provide your NVIDIA NIM API key (nvapi-...).",
        )

    headers = {
        "Authorization": f"Bearer {cleaned_key}",
        "Accept": "application/json",
    }

    async with _borrow_client(client) as http:
        try:
            resp = await http.get(NIM_MODELS_URL, headers=headers, timeout=DEFAULT_TIMEOUT)
        except httpx.TimeoutException as exc:
            raise HTTPException(
                status_code=504,
                detail=f"Timed out contacting NVIDIA NIM models endpoint ({type(exc).__name__}).",
            ) from None
        except httpx.RequestError as exc:
            raise HTTPException(
                status_code=502,
                detail=f"Network error contacting NVIDIA NIM models endpoint ({type(exc).__name__}).",
            ) from None

    if resp.status_code != 200:
        safe_detail = sanitize_error_message(resp.text, secrets=[cleaned_key])
        raise HTTPException(status_code=resp.status_code, detail=safe_detail)

    try:
        data = resp.json()
    except ValueError:
        raise HTTPException(
            status_code=502,
            detail="Invalid JSON received from NVIDIA NIM models endpoint.",
        ) from None

    raw_items = data.get("data", []) if isinstance(data, dict) else []
    models: list[ModelInfo] = []
    seen: set[str] = set()
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        model_id = str(item.get("id", "")).strip()
        if not model_id or model_id in seen:
            continue
        seen.add(model_id)
        owned_by = str(item.get("owned_by", "nvidia") or "nvidia").strip()
        models.append(ModelInfo(id=model_id, owned_by=owned_by))

    models.sort(key=lambda m: m.id.lower())
    return ModelsResponse(
        status="ok",
        count=len(models),
        models=models,
        model_ids=[m.id for m in models],
    )


def _compute_metrics(
    start_time: float,
    end_time: float,
    first_token_time: float | None,
    last_token_time: float | None,
    first_reasoning_time: float | None,
    first_answer_time: float | None,
    content_chars: int,
    reasoning_chars: int,
    usage: dict[str, Any] | None,
    finish_reason: str | None,
    max_tokens: int,
) -> dict[str, Any]:
    total_ms = round(max(1.0, (end_time - start_time) * 1000.0), 1)
    total_time_s = round(max(0.001, total_ms / 1000.0), 3)

    ttft_ms = (
        round(max(0.0, (first_token_time - start_time) * 1000.0), 1)
        if first_token_time is not None
        else None
    )
    first_answer_ms = (
        round(max(0.0, (first_answer_time - start_time) * 1000.0), 1)
        if first_answer_time is not None
        else None
    )

    if first_reasoning_time is not None:
        if first_answer_time is not None and first_answer_time >= first_reasoning_time:
            reasoning_ms = round(max(0.0, (first_answer_time - first_reasoning_time) * 1000.0), 1)
        else:
            reasoning_ms = round(max(0.0, (end_time - first_reasoning_time) * 1000.0), 1)
    else:
        reasoning_ms = 0.0

    if first_answer_time is not None:
        generation_ms = round(max(0.0, (end_time - first_answer_time) * 1000.0), 1)
    else:
        generation_ms = 0.0

    # Token accounting: prefer real upstream usage, fall back to deterministic char/4 estimation
    est_reasoning = max(1, round(reasoning_chars / 4)) if reasoning_chars > 0 else 0
    est_answer = max(1, round(content_chars / 4)) if content_chars > 0 else 0
    total_chars = content_chars + reasoning_chars

    usage_source = "estimated"
    completion_tokens = usage.get("completion_tokens") if isinstance(usage, dict) else None
    details = usage.get("completion_tokens_details") if isinstance(usage, dict) else None
    upstream_reasoning = details.get("reasoning_tokens") if isinstance(details, dict) else None

    if isinstance(completion_tokens, int) and completion_tokens > 0:
        usage_source = "upstream"
        total_tokens = completion_tokens
        if isinstance(upstream_reasoning, int) and upstream_reasoning >= 0:
            reasoning_tokens = min(upstream_reasoning, total_tokens)
            answer_tokens = max(0, total_tokens - reasoning_tokens)
        elif reasoning_chars == 0:
            reasoning_tokens = 0
            answer_tokens = total_tokens
        elif content_chars == 0:
            reasoning_tokens = total_tokens
            answer_tokens = 0
        else:
            ratio = reasoning_chars / max(1, total_chars)
            reasoning_tokens = max(1, min(total_tokens - 1, round(total_tokens * ratio)))
            answer_tokens = max(0, total_tokens - reasoning_tokens)
    else:
        reasoning_tokens = est_reasoning
        answer_tokens = est_answer
        total_tokens = reasoning_tokens + answer_tokens

    if total_tokens > 1 and first_token_time is not None and last_token_time is not None:
        decode_span_ms = max(0.0, (last_token_time - first_token_time) * 1000.0)
        itl_ms: float | None = round(decode_span_ms / (total_tokens - 1), 2)
    else:
        itl_ms = None

    tokens_per_sec = round(total_tokens / total_time_s, 1) if total_tokens > 0 else 0.0

    truncated = finish_reason == "length"
    truncation_stage: TruncationStage | None = None
    if truncated:
        truncation_stage = "reasoning" if content_chars == 0 else "answer"

    return {
        "ttft_ms": ttft_ms,
        "first_answer_ms": first_answer_ms,
        "reasoning_ms": reasoning_ms,
        "generation_ms": generation_ms,
        "itl_ms": itl_ms,
        "total_ms": total_ms,
        "total_time_s": total_time_s,
        "reasoning_tokens": reasoning_tokens,
        "answer_tokens": answer_tokens,
        "total_tokens": total_tokens,
        "output_tokens_est": total_tokens,
        "reasoning_tokens_est": reasoning_tokens,
        "usage_source": usage_source,
        "tokens_per_sec": tokens_per_sec,
        "finish_reason": finish_reason,
        "truncated": truncated,
        "truncation_stage": truncation_stage,
        "max_tokens": max_tokens,
    }


def _should_retry_without_stream_options(status_code: int, raw_body: str) -> bool:
    if status_code not in (400, 422):
        return False
    lowered = raw_body.lower()
    return "stream_options" in lowered or "include_usage" in lowered


async def _consume_sse_stream(
    response: httpx.Response,
    request_id: str,
    start_time: float,
    provider: str,
    provider_name: str,
    model: str,
    primary_status: int | None,
    rate_limited: bool,
    fallback_triggered: bool,
    enable_thinking: bool,
    max_tokens: int,
    metrics_store: SessionMetricsStore | None,
) -> AsyncIterator[str]:
    yield format_sse(
        {
            "type": "meta",
            "request_id": request_id,
            "provider": provider,
            "provider_name": provider_name,
            "model": model,
            "http_status": response.status_code,
            "primary_status": primary_status,
            "rate_limited": rate_limited,
            "fallback_triggered": fallback_triggered,
        }
    )

    first_token_time: float | None = None
    last_token_time: float | None = None
    first_reasoning_time: float | None = None
    first_answer_time: float | None = None
    content_chars = 0
    reasoning_chars = 0
    usage: dict[str, Any] | None = None
    finish_reason: str | None = None

    async for raw_line in response.aiter_lines():
        line = raw_line.strip()
        if not line or line.startswith(":"):
            continue
        if not line.startswith("data:"):
            continue

        data_str = line[5:].strip()
        if not data_str:
            continue
        if data_str == "[DONE]":
            break

        try:
            chunk = json.loads(data_str)
        except ValueError:
            continue

        if not isinstance(chunk, dict):
            continue

        if isinstance(chunk.get("usage"), dict):
            usage = chunk["usage"]

        choices = chunk.get("choices")
        if not isinstance(choices, list) or not choices:
            continue

        first_choice = choices[0]
        if not isinstance(first_choice, dict):
            continue

        chunk_finish = first_choice.get("finish_reason")
        if isinstance(chunk_finish, str) and chunk_finish:
            finish_reason = chunk_finish

        delta = first_choice.get("delta")
        if not isinstance(delta, dict):
            continue

        reasoning = delta.get("reasoning_content")
        if reasoning is None:
            reasoning = delta.get("reasoning")
        if isinstance(reasoning, str) and reasoning:
            now = time.perf_counter()
            if first_token_time is None:
                first_token_time = now
            if first_reasoning_time is None:
                first_reasoning_time = now
            last_token_time = now
            reasoning_chars += len(reasoning)
            yield format_sse({"type": "reasoning", "delta": reasoning})

        content = delta.get("content")
        if isinstance(content, str) and content:
            now = time.perf_counter()
            if first_token_time is None:
                first_token_time = now
            if first_answer_time is None:
                first_answer_time = now
            last_token_time = now
            content_chars += len(content)
            yield format_sse({"type": "content", "delta": content})

    end_time = time.perf_counter()
    metrics = _compute_metrics(
        start_time=start_time,
        end_time=end_time,
        first_token_time=first_token_time,
        last_token_time=last_token_time,
        first_reasoning_time=first_reasoning_time,
        first_answer_time=first_answer_time,
        content_chars=content_chars,
        reasoning_chars=reasoning_chars,
        usage=usage,
        finish_reason=finish_reason,
        max_tokens=max_tokens,
    )

    if metrics_store is not None:
        metrics_store.record(
            RunMetricRecord(
                request_id=request_id,
                model=model,
                provider=provider,
                provider_name=provider_name,
                enable_thinking=enable_thinking,
                http_status=response.status_code,
                ok=True,
                ttft_ms=metrics["ttft_ms"],
                first_answer_ms=metrics["first_answer_ms"],
                total_ms=metrics["total_ms"],
                tokens_per_sec=metrics["tokens_per_sec"],
                total_tokens=metrics["total_tokens"],
                rate_limited=rate_limited,
                fallback_triggered=fallback_triggered,
                truncated=metrics["truncated"],
                truncation_stage=metrics["truncation_stage"],
                finish_reason=metrics["finish_reason"],
                error_code=None,
            )
        )

    yield format_sse(
        {
            "type": "done",
            "request_id": request_id,
            "provider": provider,
            "provider_name": provider_name,
            "model": model,
            "http_status": response.status_code,
            "primary_status": primary_status,
            "rate_limited": rate_limited,
            "fallback_triggered": fallback_triggered,
            "usage": usage,
            **metrics,
        }
    )


def _record_error_metric(
    metrics_store: SessionMetricsStore | None,
    request_id: str,
    model: str,
    provider: str,
    provider_name: str,
    enable_thinking: bool,
    http_status: int,
    total_ms: float,
    rate_limited: bool,
    fallback_triggered: bool,
    error_code: ErrorCode,
) -> None:
    if metrics_store is None:
        return
    metrics_store.record(
        RunMetricRecord(
            request_id=request_id,
            model=model,
            provider=provider,
            provider_name=provider_name,
            enable_thinking=enable_thinking,
            http_status=http_status,
            ok=False,
            ttft_ms=None,
            first_answer_ms=None,
            total_ms=total_ms,
            tokens_per_sec=0.0,
            total_tokens=0,
            rate_limited=rate_limited,
            fallback_triggered=fallback_triggered,
            truncated=False,
            truncation_stage=None,
            finish_reason=None,
            error_code=error_code,
        )
    )


async def stream_chat_events(
    req: ChatRequest,
    nim_api_key: str | None,
    secondary_api_key: str | None,
    request_id: str | None = None,
    client: httpx.AsyncClient | None = None,
    metrics_store: SessionMetricsStore | None = None,
) -> AsyncIterator[str]:
    req_id = request_id or generate_request_id()
    clean_nim_key = (nim_api_key or "").strip()
    clean_secondary_key = (secondary_api_key or "").strip()
    secrets = [clean_nim_key, clean_secondary_key]

    if req.target == "nim":
        if not clean_nim_key:
            yield _format_route_event(
                request_id=req_id,
                hop=1,
                stage="primary",
                provider="nim",
                provider_name="NVIDIA NIM",
                model=req.model,
                status="error",
                http_status=401,
                error_code="AUTH_INVALID",
                detail="Missing X-NIM-API-Key header.",
            )
            _record_error_metric(
                metrics_store, req_id, req.model, "nim", "NVIDIA NIM", req.enable_thinking,
                401, 1.0, False, False, "AUTH_INVALID",
            )
            yield format_sse(
                {
                    "type": "error",
                    "request_id": req_id,
                    "error_code": "AUTH_INVALID",
                    "http_status": 401,
                    "primary_status": 401,
                    "provider": "nim",
                    "provider_name": "NVIDIA NIM",
                    "model": req.model,
                    "rate_limited": False,
                    "fallback_triggered": False,
                    "message": "Missing X-NIM-API-Key header. Enter your NVIDIA NIM API key (nvapi-...).",
                }
            )
            return
        primary_url = NIM_CHAT_URL
        primary_key = clean_nim_key
        primary_provider_name = "NVIDIA NIM"
        primary_model = req.model
    else:
        if req.secondary_provider is None:
            _record_error_metric(
                metrics_store, req_id, req.model, "secondary", "Secondary", req.enable_thinking,
                400, 1.0, False, False, "UPSTREAM_ERROR",
            )
            yield format_sse(
                {
                    "type": "error",
                    "request_id": req_id,
                    "error_code": "UPSTREAM_ERROR",
                    "http_status": 400,
                    "primary_status": 400,
                    "provider": "secondary",
                    "provider_name": "Secondary",
                    "model": req.model,
                    "rate_limited": False,
                    "fallback_triggered": False,
                    "message": "Secondary provider configuration is required when target='secondary'.",
                }
            )
            return
        if not clean_secondary_key:
            _record_error_metric(
                metrics_store, req_id, req.secondary_provider.model or req.model,
                "secondary", req.secondary_provider.name, req.enable_thinking,
                401, 1.0, False, False, "AUTH_INVALID",
            )
            yield format_sse(
                {
                    "type": "error",
                    "request_id": req_id,
                    "error_code": "AUTH_INVALID",
                    "http_status": 401,
                    "primary_status": 401,
                    "provider": "secondary",
                    "provider_name": req.secondary_provider.name,
                    "model": req.secondary_provider.model or req.model,
                    "rate_limited": False,
                    "fallback_triggered": False,
                    "message": "Missing X-Secondary-API-Key header for the secondary provider.",
                }
            )
            return
        primary_url = build_chat_url(req.secondary_provider.base_url)
        primary_key = clean_secondary_key
        primary_provider_name = req.secondary_provider.name
        primary_model = req.model or req.secondary_provider.model

    messages_payload = [{"role": m.role, "content": m.content} for m in req.messages]
    payload: dict[str, Any] = {
        "model": primary_model,
        "messages": messages_payload,
        "temperature": req.temperature,
        "max_tokens": req.max_tokens,
        "stream": True,
        "stream_options": {"include_usage": True},
    }
    if req.target == "nim" and not req.enable_thinking:
        payload["chat_template_kwargs"] = {"enable_thinking": False}

    headers = {
        "Authorization": f"Bearer {primary_key}",
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
    }

    start_time = time.perf_counter()
    hop_number = 1

    yield _format_route_event(
        request_id=req_id,
        hop=hop_number,
        stage="primary",
        provider=req.target,
        provider_name=primary_provider_name,
        model=primary_model,
        status="attempting",
        detail=f"Dispatching to {primary_provider_name} ({primary_model})",
    )

    async with _borrow_client(client) as http:
        status_code: int = 0
        raw_body: str = ""
        retry_after: str | None = None
        retry_after_seconds: float | None = None

        for attempt in range(2):
            attempt_start = time.perf_counter()
            try:
                async with http.stream(
                    "POST",
                    primary_url,
                    headers=headers,
                    json=payload,
                    timeout=DEFAULT_TIMEOUT,
                ) as resp:
                    hop_latency = round((time.perf_counter() - attempt_start) * 1000.0, 1)
                    if resp.status_code == 200:
                        yield _format_route_event(
                            request_id=req_id,
                            hop=hop_number,
                            stage="primary" if attempt == 0 else "retry",
                            provider=req.target,
                            provider_name=primary_provider_name,
                            model=primary_model,
                            status="ok",
                            http_status=200,
                            latency_ms=hop_latency,
                            detail="200 OK — SSE stream established",
                        )
                        async for event in _consume_sse_stream(
                            response=resp,
                            request_id=req_id,
                            start_time=start_time,
                            provider=req.target,
                            provider_name=primary_provider_name,
                            model=primary_model,
                            primary_status=None,
                            rate_limited=False,
                            fallback_triggered=False,
                            enable_thinking=req.enable_thinking,
                            max_tokens=req.max_tokens,
                            metrics_store=metrics_store,
                        ):
                            yield event
                        return

                    raw_body = (await resp.aread()).decode("utf-8", errors="replace")
                    status_code = resp.status_code
                    retry_after = resp.headers.get("retry-after")
                    retry_after_seconds = parse_retry_after(retry_after)

                    if attempt == 0 and "stream_options" in payload and _should_retry_without_stream_options(status_code, raw_body):
                        payload = {k: v for k, v in payload.items() if k != "stream_options"}
                        hop_number += 1
                        yield _format_route_event(
                            request_id=req_id,
                            hop=hop_number,
                            stage="retry",
                            provider=req.target,
                            provider_name=primary_provider_name,
                            model=primary_model,
                            status="attempting",
                            http_status=status_code,
                            latency_ms=hop_latency,
                            detail="Upstream rejected stream_options; retrying without include_usage",
                        )
                        continue
                    break
            except httpx.TimeoutException:
                total_ms = round(max(1.0, (time.perf_counter() - start_time) * 1000.0), 1)
                yield _format_route_event(
                    request_id=req_id,
                    hop=hop_number,
                    stage="primary",
                    provider=req.target,
                    provider_name=primary_provider_name,
                    model=primary_model,
                    status="error",
                    http_status=504,
                    latency_ms=total_ms,
                    error_code="UPSTREAM_TIMEOUT",
                    detail="Upstream timed out",
                )
                _record_error_metric(
                    metrics_store, req_id, primary_model, req.target, primary_provider_name,
                    req.enable_thinking, 504, total_ms, False, False, "UPSTREAM_TIMEOUT",
                )
                yield format_sse(
                    {
                        "type": "error",
                        "request_id": req_id,
                        "error_code": "UPSTREAM_TIMEOUT",
                        "http_status": 504,
                        "primary_status": 504,
                        "provider": req.target,
                        "provider_name": primary_provider_name,
                        "model": primary_model,
                        "rate_limited": False,
                        "fallback_triggered": False,
                        "total_ms": total_ms,
                        "total_time_s": round(total_ms / 1000.0, 3),
                        "message": f"Timed out waiting for {primary_provider_name} ({primary_model}).",
                    }
                )
                return
            except httpx.RequestError as exc:
                total_ms = round(max(1.0, (time.perf_counter() - start_time) * 1000.0), 1)
                safe_err = sanitize_error_message(f"Network error ({type(exc).__name__})", secrets=secrets)
                yield _format_route_event(
                    request_id=req_id,
                    hop=hop_number,
                    stage="primary",
                    provider=req.target,
                    provider_name=primary_provider_name,
                    model=primary_model,
                    status="error",
                    http_status=502,
                    latency_ms=total_ms,
                    error_code="UPSTREAM_ERROR",
                    detail=safe_err,
                )
                _record_error_metric(
                    metrics_store, req_id, primary_model, req.target, primary_provider_name,
                    req.enable_thinking, 502, total_ms, False, False, "UPSTREAM_ERROR",
                )
                yield format_sse(
                    {
                        "type": "error",
                        "request_id": req_id,
                        "error_code": "UPSTREAM_ERROR",
                        "http_status": 502,
                        "primary_status": 502,
                        "provider": req.target,
                        "provider_name": primary_provider_name,
                        "model": primary_model,
                        "rate_limited": False,
                        "fallback_triggered": False,
                        "total_ms": total_ms,
                        "total_time_s": round(total_ms / 1000.0, 3),
                        "message": safe_err,
                    }
                )
                return

        if status_code == 429 and req.target == "nim":
            can_fallback = bool(
                req.auto_fallback_on_429
                and req.secondary_provider is not None
                and clean_secondary_key
            )
            safe_429_msg = sanitize_error_message(raw_body, secrets=secrets)
            hop_ms = round((time.perf_counter() - start_time) * 1000.0, 1)

            yield _format_route_event(
                request_id=req_id,
                hop=hop_number,
                stage="primary",
                provider="nim",
                provider_name="NVIDIA NIM",
                model=primary_model,
                status="rate_limited",
                http_status=429,
                latency_ms=hop_ms,
                error_code="RATE_LIMITED_429",
                retry_after=retry_after,
                retry_after_seconds=retry_after_seconds,
                detail=safe_429_msg,
            )

            yield format_sse(
                {
                    "type": "rate_limit",
                    "request_id": req_id,
                    "error_code": "RATE_LIMITED_429",
                    "http_status": 429,
                    "primary_status": 429,
                    "retry_after": retry_after,
                    "retry_after_seconds": retry_after_seconds,
                    "fallback_attempting": can_fallback,
                    "provider": "nim",
                    "model": primary_model,
                    "message": (
                        f"HTTP 429 Too Many Requests from NVIDIA NIM ({safe_429_msg}). "
                        + (
                            f"Re-routing to {req.secondary_provider.name} ({req.secondary_provider.model})."
                            if can_fallback and req.secondary_provider is not None
                            else "Auto-fallback is disabled or no secondary provider is configured."
                        )
                    ),
                }
            )

            if not can_fallback or req.secondary_provider is None:
                total_ms = round(max(1.0, (time.perf_counter() - start_time) * 1000.0), 1)
                _record_error_metric(
                    metrics_store, req_id, primary_model, "nim", "NVIDIA NIM",
                    req.enable_thinking, 429, total_ms, True, False, "RATE_LIMITED_429",
                )
                yield format_sse(
                    {
                        "type": "error",
                        "request_id": req_id,
                        "error_code": "RATE_LIMITED_429",
                        "http_status": 429,
                        "primary_status": 429,
                        "retry_after": retry_after,
                        "retry_after_seconds": retry_after_seconds,
                        "provider": "nim",
                        "provider_name": "NVIDIA NIM",
                        "model": primary_model,
                        "rate_limited": True,
                        "fallback_triggered": False,
                        "total_ms": total_ms,
                        "total_time_s": round(total_ms / 1000.0, 3),
                        "message": f"Rate limited (429 Too Many Requests): {safe_429_msg}",
                    }
                )
                return

            fb = req.secondary_provider
            fb_url = build_chat_url(fb.base_url)
            fb_payload: dict[str, Any] = {
                "model": fb.model,
                "messages": messages_payload,
                "temperature": req.temperature,
                "max_tokens": req.max_tokens,
                "stream": True,
                "stream_options": {"include_usage": True},
            }
            fb_headers = {
                "Authorization": f"Bearer {clean_secondary_key}",
                "Content-Type": "application/json",
                "Accept": "text/event-stream",
            }

            hop_number += 1
            yield _format_route_event(
                request_id=req_id,
                hop=hop_number,
                stage="fallback",
                provider="secondary",
                provider_name=fb.name,
                model=fb.model,
                status="attempting",
                detail=f"Fallback routing to {fb.name} ({fb.model})",
            )

            fb_status = 0
            fb_body = ""
            for fb_attempt in range(2):
                fb_start = time.perf_counter()
                try:
                    async with http.stream(
                        "POST",
                        fb_url,
                        headers=fb_headers,
                        json=fb_payload,
                        timeout=DEFAULT_TIMEOUT,
                    ) as fb_resp:
                        fb_latency = round((time.perf_counter() - fb_start) * 1000.0, 1)
                        if fb_resp.status_code == 200:
                            yield _format_route_event(
                                request_id=req_id,
                                hop=hop_number,
                                stage="fallback",
                                provider="secondary",
                                provider_name=fb.name,
                                model=fb.model,
                                status="ok",
                                http_status=200,
                                latency_ms=fb_latency,
                                detail=f"Fallback 200 OK via {fb.name}",
                            )
                            async for event in _consume_sse_stream(
                                response=fb_resp,
                                request_id=req_id,
                                start_time=start_time,
                                provider="secondary",
                                provider_name=fb.name,
                                model=fb.model,
                                primary_status=429,
                                rate_limited=True,
                                fallback_triggered=True,
                                enable_thinking=req.enable_thinking,
                                max_tokens=req.max_tokens,
                                metrics_store=metrics_store,
                            ):
                                yield event
                            return

                        fb_body = (await fb_resp.aread()).decode("utf-8", errors="replace")
                        fb_status = fb_resp.status_code
                        if fb_attempt == 0 and "stream_options" in fb_payload and _should_retry_without_stream_options(fb_status, fb_body):
                            fb_payload = {k: v for k, v in fb_payload.items() if k != "stream_options"}
                            continue
                        break
                except httpx.TimeoutException:
                    total_ms = round(max(1.0, (time.perf_counter() - start_time) * 1000.0), 1)
                    yield _format_route_event(
                        request_id=req_id,
                        hop=hop_number,
                        stage="fallback",
                        provider="secondary",
                        provider_name=fb.name,
                        model=fb.model,
                        status="error",
                        http_status=504,
                        latency_ms=total_ms,
                        error_code="UPSTREAM_TIMEOUT",
                        detail="Fallback provider timed out",
                    )
                    _record_error_metric(
                        metrics_store, req_id, fb.model, "secondary", fb.name,
                        req.enable_thinking, 504, total_ms, True, True, "UPSTREAM_TIMEOUT",
                    )
                    yield format_sse(
                        {
                            "type": "error",
                            "request_id": req_id,
                            "error_code": "UPSTREAM_TIMEOUT",
                            "http_status": 504,
                            "primary_status": 429,
                            "provider": "secondary",
                            "provider_name": fb.name,
                            "model": fb.model,
                            "rate_limited": True,
                            "fallback_triggered": True,
                            "total_ms": total_ms,
                            "total_time_s": round(total_ms / 1000.0, 3),
                            "message": f"Fallback to {fb.name} ({fb.model}) timed out after primary 429.",
                        }
                    )
                    return
                except httpx.RequestError as exc:
                    total_ms = round(max(1.0, (time.perf_counter() - start_time) * 1000.0), 1)
                    safe_fb_net = sanitize_error_message(f"Network error ({type(exc).__name__})", secrets=secrets)
                    yield _format_route_event(
                        request_id=req_id,
                        hop=hop_number,
                        stage="fallback",
                        provider="secondary",
                        provider_name=fb.name,
                        model=fb.model,
                        status="error",
                        http_status=502,
                        latency_ms=total_ms,
                        error_code="UPSTREAM_ERROR",
                        detail=safe_fb_net,
                    )
                    _record_error_metric(
                        metrics_store, req_id, fb.model, "secondary", fb.name,
                        req.enable_thinking, 502, total_ms, True, True, "UPSTREAM_ERROR",
                    )
                    yield format_sse(
                        {
                            "type": "error",
                            "request_id": req_id,
                            "error_code": "UPSTREAM_ERROR",
                            "http_status": 502,
                            "primary_status": 429,
                            "provider": "secondary",
                            "provider_name": fb.name,
                            "model": fb.model,
                            "rate_limited": True,
                            "fallback_triggered": True,
                            "total_ms": total_ms,
                            "total_time_s": round(total_ms / 1000.0, 3),
                            "message": f"Fallback to {fb.name} failed: {safe_fb_net}",
                        }
                    )
                    return

            safe_fb_err = sanitize_error_message(fb_body, secrets=secrets)
            fb_error_code = classify_error(fb_status, safe_fb_err)
            total_ms = round(max(1.0, (time.perf_counter() - start_time) * 1000.0), 1)
            yield _format_route_event(
                request_id=req_id,
                hop=hop_number,
                stage="fallback",
                provider="secondary",
                provider_name=fb.name,
                model=fb.model,
                status="error",
                http_status=fb_status,
                latency_ms=total_ms,
                error_code=fb_error_code,
                detail=safe_fb_err,
            )
            _record_error_metric(
                metrics_store, req_id, fb.model, "secondary", fb.name,
                req.enable_thinking, fb_status, total_ms, True, True, fb_error_code,
            )
            yield format_sse(
                {
                    "type": "error",
                    "request_id": req_id,
                    "error_code": fb_error_code,
                    "http_status": fb_status,
                    "primary_status": 429,
                    "provider": "secondary",
                    "provider_name": fb.name,
                    "model": fb.model,
                    "rate_limited": True,
                    "fallback_triggered": True,
                    "total_ms": total_ms,
                    "total_time_s": round(total_ms / 1000.0, 3),
                    "message": f"Fallback to {fb.name} failed ({fb_status}): {safe_fb_err}",
                }
            )
            return

        safe_detail = sanitize_error_message(raw_body, secrets=secrets)
        err_code = classify_error(status_code, safe_detail)
        total_ms = round(max(1.0, (time.perf_counter() - start_time) * 1000.0), 1)
        yield _format_route_event(
            request_id=req_id,
            hop=hop_number,
            stage="primary",
            provider=req.target,
            provider_name=primary_provider_name,
            model=primary_model,
            status="rate_limited" if status_code == 429 else "error",
            http_status=status_code,
            latency_ms=total_ms,
            error_code=err_code,
            retry_after=retry_after,
            retry_after_seconds=retry_after_seconds,
            detail=safe_detail,
        )
        _record_error_metric(
            metrics_store, req_id, primary_model, req.target, primary_provider_name,
            req.enable_thinking, status_code, total_ms, status_code == 429, False, err_code,
        )
        yield format_sse(
            {
                "type": "error",
                "request_id": req_id,
                "error_code": err_code,
                "http_status": status_code,
                "primary_status": status_code,
                "retry_after": retry_after,
                "retry_after_seconds": retry_after_seconds,
                "provider": req.target,
                "provider_name": primary_provider_name,
                "model": primary_model,
                "rate_limited": status_code == 429,
                "fallback_triggered": False,
                "total_ms": total_ms,
                "total_time_s": round(total_ms / 1000.0, 3),
                "message": safe_detail,
            }
        )
