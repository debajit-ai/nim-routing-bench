from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass

from .schemas import ErrorCode, MetricsSummaryResponse, ModelMetricsSummary, TruncationStage


def _percentile(sorted_values: list[float], pct: float) -> float | None:
    if not sorted_values:
        return None
    if len(sorted_values) == 1:
        return round(sorted_values[0], 1)
    k = (len(sorted_values) - 1) * (pct / 100.0)
    f = int(k)
    c = min(f + 1, len(sorted_values) - 1)
    if f == c:
        return round(sorted_values[f], 1)
    interpolated = sorted_values[f] + (sorted_values[c] - sorted_values[f]) * (k - f)
    return round(interpolated, 1)


@dataclass(frozen=True)
class RunMetricRecord:
    """Rolling telemetry record. Strictly excludes prompts, outputs, and API keys."""

    request_id: str
    model: str
    provider: str
    provider_name: str
    enable_thinking: bool
    http_status: int
    ok: bool
    ttft_ms: float | None
    first_answer_ms: float | None
    total_ms: float
    tokens_per_sec: float
    total_tokens: int
    rate_limited: bool
    fallback_triggered: bool
    truncated: bool
    truncation_stage: TruncationStage | None
    finish_reason: str | None
    error_code: ErrorCode | None = None


class SessionMetricsStore:
    def __init__(self, max_entries: int = 500) -> None:
        self._records: deque[RunMetricRecord] = deque(maxlen=max_entries)

    def record(self, entry: RunMetricRecord) -> None:
        self._records.append(entry)

    def reset(self) -> None:
        self._records.clear()

    def count(self) -> int:
        return len(self._records)

    def summary(self) -> MetricsSummaryResponse:
        entries = list(self._records)
        if not entries:
            return MetricsSummaryResponse()

        ttfts = sorted(r.ttft_ms for r in entries if r.ok and r.ttft_ms is not None)
        tps_vals = [r.tokens_per_sec for r in entries if r.ok and r.tokens_per_sec > 0]

        by_model: dict[str, list[RunMetricRecord]] = defaultdict(list)
        for item in entries:
            by_model[item.model].append(item)

        per_model: list[ModelMetricsSummary] = []
        for model_id, model_rows in by_model.items():
            m_ttfts = sorted(r.ttft_ms for r in model_rows if r.ok and r.ttft_ms is not None)
            m_tps = [r.tokens_per_sec for r in model_rows if r.ok and r.tokens_per_sec > 0]
            per_model.append(
                ModelMetricsSummary(
                    model=model_id,
                    runs=len(model_rows),
                    ok_runs=sum(1 for r in model_rows if r.ok),
                    p50_ttft_ms=_percentile(m_ttfts, 50.0),
                    p95_ttft_ms=_percentile(m_ttfts, 95.0),
                    mean_tokens_per_sec=round(sum(m_tps) / len(m_tps), 1) if m_tps else None,
                    rate_limited_429_count=sum(1 for r in model_rows if r.rate_limited),
                    fallback_count=sum(1 for r in model_rows if r.fallback_triggered),
                    truncation_count=sum(1 for r in model_rows if r.truncated),
                )
            )

        per_model.sort(key=lambda m: (-m.runs, m.model.lower()))

        ok_count = sum(1 for r in entries if r.ok)
        return MetricsSummaryResponse(
            status="ok",
            total_runs=len(entries),
            successful_runs=ok_count,
            error_runs=len(entries) - ok_count,
            p50_ttft_ms=_percentile(ttfts, 50.0),
            p95_ttft_ms=_percentile(ttfts, 95.0),
            mean_ttft_ms=round(sum(ttfts) / len(ttfts), 1) if ttfts else None,
            mean_tokens_per_sec=round(sum(tps_vals) / len(tps_vals), 1) if tps_vals else None,
            rate_limited_429_count=sum(1 for r in entries if r.rate_limited),
            fallback_count=sum(1 for r in entries if r.fallback_triggered),
            truncation_count=sum(1 for r in entries if r.truncated),
            per_model=per_model,
        )
