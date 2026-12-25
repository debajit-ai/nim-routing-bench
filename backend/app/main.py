from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import Depends, FastAPI, Header, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from .metrics import SessionMetricsStore
from .nim_client import (
    create_pooled_client,
    fetch_nim_models,
    generate_request_id,
    stream_chat_events,
)
from .schemas import (
    ChatRequest,
    MetricsResetResponse,
    MetricsSummaryResponse,
    ModelsResponse,
)

ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]

_default_metrics_store = SessionMetricsStore()


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    application.state.http_client = create_pooled_client()
    application.state.metrics_store = _default_metrics_store
    try:
        yield
    finally:
        client: httpx.AsyncClient | None = getattr(application.state, "http_client", None)
        if client is not None:
            await client.aclose()
            application.state.http_client = None


app = FastAPI(
    title="NIM Routing Bench API",
    version="2.0.0",
    description="Pooled, observable FastAPI SSE gateway for NVIDIA NIM and OpenAI-compatible fallback routing.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-NIM-API-Key", "X-Secondary-API-Key"],
    expose_headers=["X-Request-ID"],
)


@app.middleware("http")
async def attach_request_id(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
    request_id = generate_request_id()
    request.state.request_id = request_id
    response: Response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    return response


def get_http_client(request: Request) -> httpx.AsyncClient | None:
    """Return the lifespan-managed pooled httpx client (overridable in tests)."""
    return getattr(request.app.state, "http_client", None)


def get_metrics_store(request: Request) -> SessionMetricsStore:
    store: SessionMetricsStore | None = getattr(request.app.state, "metrics_store", None)
    if store is None:
        return _default_metrics_store
    return store


@app.get("/api/health")
async def health_check(request: Request) -> dict[str, object]:
    pooled = getattr(request.app.state, "http_client", None) is not None
    return {
        "status": "ok",
        "service": "nim-routing-bench",
        "pooled_client": pooled,
    }


@app.get("/api/metrics/summary", response_model=MetricsSummaryResponse)
async def metrics_summary(
    store: SessionMetricsStore = Depends(get_metrics_store),
) -> MetricsSummaryResponse:
    return store.summary()


@app.post("/api/metrics/reset", response_model=MetricsResetResponse)
async def metrics_reset(
    store: SessionMetricsStore = Depends(get_metrics_store),
) -> MetricsResetResponse:
    store.reset()
    return MetricsResetResponse(status="ok", reset=True)


@app.get("/api/nim/models", response_model=ModelsResponse)
async def list_nim_models(
    x_nim_api_key: str | None = Header(default=None, alias="X-NIM-API-Key"),
    client: httpx.AsyncClient | None = Depends(get_http_client),
) -> ModelsResponse:
    return await fetch_nim_models(api_key=x_nim_api_key or "", client=client)


@app.post("/api/nim/chat")
async def chat_completions_proxy(
    payload: ChatRequest,
    request: Request,
    x_nim_api_key: str | None = Header(default=None, alias="X-NIM-API-Key"),
    x_secondary_api_key: str | None = Header(default=None, alias="X-Secondary-API-Key"),
    client: httpx.AsyncClient | None = Depends(get_http_client),
    store: SessionMetricsStore = Depends(get_metrics_store),
) -> StreamingResponse:
    request_id: str = getattr(request.state, "request_id", None) or generate_request_id()
    return StreamingResponse(
        stream_chat_events(
            req=payload,
            nim_api_key=x_nim_api_key,
            secondary_api_key=x_secondary_api_key,
            request_id=request_id,
            client=client,
            metrics_store=store,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "X-Request-ID": request_id,
        },
    )
