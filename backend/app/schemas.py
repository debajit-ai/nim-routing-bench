from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

ErrorCode = Literal[
    "AUTH_INVALID",
    "RATE_LIMITED_429",
    "MODEL_UNAVAILABLE",
    "UPSTREAM_TIMEOUT",
    "UPSTREAM_ERROR",
]

TruncationStage = Literal["reasoning", "answer"]


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str


class SecondaryProviderConfig(BaseModel):
    name: str = Field(default="Secondary", min_length=1, max_length=64)
    base_url: str = Field(min_length=8, max_length=512)
    model: str = Field(min_length=1, max_length=256)

    @field_validator("base_url")
    @classmethod
    def validate_base_url(cls, value: str) -> str:
        cleaned = value.strip()
        if not (cleaned.startswith("http://") or cleaned.startswith("https://")):
            raise ValueError("Secondary provider base_url must start with http:// or https://")
        return cleaned.rstrip("/")

    @field_validator("model", "name")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty")
        return cleaned


class ChatRequest(BaseModel):
    target: Literal["nim", "secondary"] = "nim"
    model: str = Field(min_length=1, max_length=256)
    messages: list[ChatMessage] = Field(min_length=1)
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    max_tokens: int = Field(default=4096, ge=1, le=16384)
    stream: bool = True
    enable_thinking: bool = True
    auto_fallback_on_429: bool = False
    secondary_provider: SecondaryProviderConfig | None = None

    @field_validator("model")
    @classmethod
    def strip_model(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Model ID cannot be empty")
        return cleaned


class ModelInfo(BaseModel):
    id: str
    owned_by: str = "nvidia"


class ModelsResponse(BaseModel):
    status: str = "ok"
    count: int
    models: list[ModelInfo]
    model_ids: list[str]


class ModelMetricsSummary(BaseModel):
    model: str
    runs: int
    ok_runs: int
    p50_ttft_ms: float | None = None
    p95_ttft_ms: float | None = None
    mean_tokens_per_sec: float | None = None
    rate_limited_429_count: int = 0
    fallback_count: int = 0
    truncation_count: int = 0


class MetricsSummaryResponse(BaseModel):
    status: str = "ok"
    total_runs: int = 0
    successful_runs: int = 0
    error_runs: int = 0
    p50_ttft_ms: float | None = None
    p95_ttft_ms: float | None = None
    mean_ttft_ms: float | None = None
    mean_tokens_per_sec: float | None = None
    rate_limited_429_count: int = 0
    fallback_count: int = 0
    truncation_count: int = 0
    per_model: list[ModelMetricsSummary] = Field(default_factory=list)


class MetricsResetResponse(BaseModel):
    status: str = "ok"
    reset: bool = True
