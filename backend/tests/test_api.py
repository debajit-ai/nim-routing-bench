from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest

from backend.app.main import app, get_http_client, get_metrics_store, lifespan
from backend.app.metrics import SessionMetricsStore


def _parse_sse(raw_text: str) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    for block in raw_text.split("\n\n"):
        line = block.strip()
        if not line.startswith("data:"):
            continue
        payload = line[5:].strip()
        if payload and payload != "[DONE]":
            events.append(json.loads(payload))
    return events


class _SSEStream(httpx.AsyncByteStream):
    def __init__(self, lines: list[str]) -> None:
        self._chunks = [f"{line}\n\n".encode("utf-8") for line in lines]

    async def __aiter__(self) -> AsyncIterator[bytes]:
        for chunk in self._chunks:
            yield chunk

    async def aclose(self) -> None:
        return None


@pytest.fixture(autouse=True)
def _isolated_metrics() -> Any:
    store = SessionMetricsStore()
    app.dependency_overrides[get_metrics_store] = lambda: store
    yield store
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_health_check_and_request_id() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        resp = await client.get("/api/health")
    assert resp.status_code == 200
    assert resp.headers.get("x-request-id", "").startswith("req_")
    body = resp.json()
    assert body["status"] == "ok"
    assert body["service"] == "nim-routing-bench"


@pytest.mark.asyncio
async def test_lifespan_initializes_and_closes_pooled_client() -> None:
    async with lifespan(app):
        pooled = getattr(app.state, "http_client", None)
        assert isinstance(pooled, httpx.AsyncClient)
        assert not pooled.is_closed
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            resp = await client.get("/api/health")
        assert resp.status_code == 200
        assert resp.json()["pooled_client"] is True

    assert getattr(app.state, "http_client", None) is None


@pytest.mark.asyncio
async def test_models_requires_api_key() -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        resp = await client.get("/api/nim/models")
    assert resp.status_code == 401
    assert resp.headers.get("x-request-id", "").startswith("req_")
    assert "X-NIM-API-Key" in resp.json()["detail"]


@pytest.mark.asyncio
async def test_models_forwards_bearer_and_sorts() -> None:
    captured_auth: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_auth.append(request.headers.get("authorization", ""))
        assert str(request.url) == "https://integrate.api.nvidia.com/v1/models"
        return httpx.Response(
            200,
            json={
                "data": [
                    {"id": "nvidia/nemotron-3-ultra-550b-a55b", "owned_by": "nvidia"},
                    {"id": "nvidia/nemotron-3.5-lightning-30b-a3b", "owned_by": "nvidia"},
                    {"id": "nvidia/nemotron-3.5-lightning-30b-a3b", "owned_by": "nvidia"},
                ]
            },
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_http_client] = lambda: mock_http
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            resp = await client.get(
                "/api/nim/models",
                headers={"X-NIM-API-Key": "nvapi-secret-test-key-123"},
            )
    finally:
        await mock_http.aclose()

    assert resp.status_code == 200
    assert captured_auth == ["Bearer nvapi-secret-test-key-123"]
    body = resp.json()
    assert body["count"] == 2
    assert body["model_ids"] == [
        "nvidia/nemotron-3-ultra-550b-a55b",
        "nvidia/nemotron-3.5-lightning-30b-a3b",
    ]


@pytest.mark.asyncio
async def test_chat_streams_reasoning_content_and_granular_telemetry() -> None:
    captured_payloads: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "https://integrate.api.nvidia.com/v1/chat/completions"
        assert request.headers.get("authorization") == "Bearer nvapi-test-key"
        captured_payloads.append(json.loads(request.content.decode("utf-8")))
        sse_lines = [
            'data: {"choices":[{"delta":{"reasoning_content":"Plan step 1. "}}]}',
            'data: {"choices":[{"delta":{"reasoning_content":"Plan step 2."}}]}',
            'data: {"choices":[{"delta":{"content":"{\\"ok\\": true}"},"finish_reason":"stop"}]}',
            'data: {"usage":{"completion_tokens":18,"completion_tokens_details":{"reasoning_tokens":10}}}',
            "data: [DONE]",
        ]
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            stream=_SSEStream(sse_lines),
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_http_client] = lambda: mock_http
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            resp = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-test-key"},
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3.5-super-vl-120b-a12b",
                    "messages": [{"role": "user", "content": "Return ok JSON"}],
                },
            )
    finally:
        await mock_http.aclose()

    assert resp.status_code == 200
    req_id = resp.headers.get("x-request-id", "")
    assert req_id.startswith("req_")
    assert captured_payloads[0]["stream_options"] == {"include_usage": True}

    events = _parse_sse(resp.text)
    route_events = [e for e in events if e["type"] == "route_event"]
    assert len(route_events) == 2
    assert route_events[0]["status"] == "attempting"
    assert route_events[1]["status"] == "ok"
    assert route_events[1]["http_status"] == 200

    reasoning = "".join(e["delta"] for e in events if e["type"] == "reasoning")
    content = "".join(e["delta"] for e in events if e["type"] == "content")
    done = next(e for e in events if e["type"] == "done")

    assert reasoning == "Plan step 1. Plan step 2."
    assert content == '{"ok": true}'
    assert done["request_id"] == req_id
    assert done["http_status"] == 200
    assert done["fallback_triggered"] is False
    assert done["rate_limited"] is False
    assert done["finish_reason"] == "stop"
    assert done["truncated"] is False
    assert done["truncation_stage"] is None
    assert done["usage_source"] == "upstream"
    assert done["reasoning_tokens"] == 10
    assert done["answer_tokens"] == 8
    assert done["total_tokens"] == 18
    assert done["ttft_ms"] is not None
    assert done["first_answer_ms"] is not None
    assert done["reasoning_ms"] >= 0
    assert done["generation_ms"] >= 0
    assert done["itl_ms"] is not None
    assert done["total_ms"] >= 1.0
    assert done["tokens_per_sec"] > 0


@pytest.mark.asyncio
async def test_chat_enable_thinking_false_sends_chat_template_kwargs() -> None:
    sent_bodies: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent_bodies.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            stream=_SSEStream(
                [
                    'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}',
                    "data: [DONE]",
                ]
            ),
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_http_client] = lambda: mock_http
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            resp_off = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-test-key"},
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3.5-super-vl-120b-a12b",
                    "messages": [{"role": "user", "content": "hi"}],
                    "enable_thinking": False,
                },
            )
            resp_on = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-test-key"},
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3.5-super-vl-120b-a12b",
                    "messages": [{"role": "user", "content": "hi"}],
                },
            )
    finally:
        await mock_http.aclose()

    assert resp_off.status_code == 200
    assert resp_on.status_code == 200
    assert len(sent_bodies) == 2
    assert sent_bodies[0]["chat_template_kwargs"] == {"enable_thinking": False}
    assert sent_bodies[0]["max_tokens"] == 4096
    assert "chat_template_kwargs" not in sent_bodies[1]
    assert sent_bodies[1]["max_tokens"] == 4096


@pytest.mark.asyncio
async def test_chat_truncation_in_reasoning_and_answer_stages() -> None:
    call_idx = 0

    def handler(_: httpx.Request) -> httpx.Response:
        nonlocal call_idx
        call_idx += 1
        if call_idx == 1:
            lines = [
                'data: {"choices":[{"delta":{"reasoning_content":"Thinking deeply..."}}]}',
                'data: {"choices":[{"delta":{},"finish_reason":"length"}]}',
                "data: [DONE]",
            ]
        else:
            lines = [
                'data: {"choices":[{"delta":{"reasoning_content":"Brief plan"}}]}',
                'data: {"choices":[{"delta":{"content":"Partial answer cut off"},"finish_reason":"length"}]}',
                "data: [DONE]",
            ]
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            stream=_SSEStream(lines),
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_http_client] = lambda: mock_http
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            r1 = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-test-key"},
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3-ultra-550b-a55b",
                    "max_tokens": 512,
                    "messages": [{"role": "user", "content": "Solve hard problem"}],
                },
            )
            r2 = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-test-key"},
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3-ultra-550b-a55b",
                    "max_tokens": 512,
                    "messages": [{"role": "user", "content": "Write essay"}],
                },
            )
    finally:
        await mock_http.aclose()

    done1 = next(e for e in _parse_sse(r1.text) if e["type"] == "done")
    done2 = next(e for e in _parse_sse(r2.text) if e["type"] == "done")

    assert done1["finish_reason"] == "length"
    assert done1["truncated"] is True
    assert done1["truncation_stage"] == "reasoning"
    assert done1["max_tokens"] == 512
    assert done1["first_answer_ms"] is None

    assert done2["finish_reason"] == "length"
    assert done2["truncated"] is True
    assert done2["truncation_stage"] == "answer"
    assert done2["first_answer_ms"] is not None


@pytest.mark.asyncio
async def test_chat_429_without_fallback_emits_route_trace_and_taxonomy() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(
            429,
            headers={"retry-after": "3.5"},
            json={"error": {"message": "Rate limit exceeded for key nvapi-super-secret"}},
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_http_client] = lambda: mock_http
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            resp = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-super-secret"},
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3.5-lightning-30b-a3b",
                    "messages": [{"role": "user", "content": "hi"}],
                    "auto_fallback_on_429": False,
                },
            )
    finally:
        await mock_http.aclose()

    assert "nvapi-super-secret" not in resp.text
    events = _parse_sse(resp.text)
    route_events = [e for e in events if e["type"] == "route_event"]
    rl_events = [e for e in events if e["type"] == "rate_limit"]
    err_events = [e for e in events if e["type"] == "error"]

    assert route_events[-1]["status"] == "rate_limited"
    assert route_events[-1]["error_code"] == "RATE_LIMITED_429"
    assert route_events[-1]["retry_after_seconds"] == 3.5

    assert len(rl_events) == 1
    assert rl_events[0]["retry_after"] == "3.5"
    assert rl_events[0]["retry_after_seconds"] == 3.5
    assert rl_events[0]["fallback_attempting"] is False

    assert len(err_events) == 1
    assert err_events[0]["http_status"] == 429
    assert err_events[0]["error_code"] == "RATE_LIMITED_429"
    assert err_events[0]["rate_limited"] is True
    assert err_events[0]["fallback_triggered"] is False


@pytest.mark.asyncio
async def test_chat_429_triggers_secondary_fallback_with_route_trace() -> None:
    called_urls: list[str] = []
    secondary_body: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        called_urls.append(url)
        if url == "https://integrate.api.nvidia.com/v1/chat/completions":
            return httpx.Response(429, headers={"retry-after": "2"}, json={"error": {"message": "Too many requests"}})
        if url == "https://api.groq.com/openai/v1/chat/completions":
            assert request.headers.get("authorization") == "Bearer gsk-secondary-secret"
            secondary_body.update(json.loads(request.content.decode("utf-8")))
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                stream=_SSEStream(
                    [
                        'data: {"choices":[{"delta":{"content":"Recovered via Groq!"},"finish_reason":"stop"}]}',
                        "data: [DONE]",
                    ]
                ),
            )
        raise AssertionError(f"Unexpected URL: {url}")

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_http_client] = lambda: mock_http
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            resp = await client.post(
                "/api/nim/chat",
                headers={
                    "X-NIM-API-Key": "nvapi-primary-secret",
                    "X-Secondary-API-Key": "gsk-secondary-secret",
                },
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3.5-lightning-30b-a3b",
                    "messages": [{"role": "user", "content": "test fallback"}],
                    "enable_thinking": False,
                    "auto_fallback_on_429": True,
                    "secondary_provider": {
                        "name": "Groq",
                        "base_url": "https://api.groq.com/openai/v1",
                        "model": "llama-3.3-70b-versatile",
                    },
                },
            )
    finally:
        await mock_http.aclose()

    assert called_urls == [
        "https://integrate.api.nvidia.com/v1/chat/completions",
        "https://api.groq.com/openai/v1/chat/completions",
    ]
    assert "chat_template_kwargs" not in secondary_body
    assert "nvapi-primary-secret" not in resp.text
    assert "gsk-secondary-secret" not in resp.text

    events = _parse_sse(resp.text)
    route_events = [e for e in events if e["type"] == "route_event"]
    assert [(e["hop"], e["stage"], e["status"]) for e in route_events] == [
        (1, "primary", "attempting"),
        (1, "primary", "rate_limited"),
        (2, "fallback", "attempting"),
        (2, "fallback", "ok"),
    ]

    meta = next(e for e in events if e["type"] == "meta")
    done = next(e for e in events if e["type"] == "done")
    content = "".join(e["delta"] for e in events if e["type"] == "content")

    assert meta["fallback_triggered"] is True
    assert meta["primary_status"] == 429
    assert meta["provider_name"] == "Groq"
    assert meta["model"] == "llama-3.3-70b-versatile"
    assert content == "Recovered via Groq!"
    assert done["fallback_triggered"] is True
    assert done["rate_limited"] is True
    assert done["http_status"] == 200


@pytest.mark.asyncio
async def test_chat_stream_options_400_graceful_retry() -> None:
    attempts: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        attempts.append(body)
        if "stream_options" in body:
            return httpx.Response(400, json={"error": {"message": "Unknown field stream_options"}})
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            stream=_SSEStream(
                [
                    'data: {"choices":[{"delta":{"content":"Fallback without stream_options"},"finish_reason":"stop"}]}',
                    "data: [DONE]",
                ]
            ),
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_http_client] = lambda: mock_http
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            resp = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-test-key"},
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3.5-lightning-30b-a3b",
                    "messages": [{"role": "user", "content": "hi"}],
                },
            )
    finally:
        await mock_http.aclose()

    assert len(attempts) == 2
    assert "stream_options" in attempts[0]
    assert "stream_options" not in attempts[1]
    events = _parse_sse(resp.text)
    done = next(e for e in events if e["type"] == "done")
    assert done["http_status"] == 200
    assert done["usage_source"] == "estimated"


@pytest.mark.asyncio
async def test_error_taxonomy_and_secret_redaction() -> None:
    mode = "auth"

    def handler(request: httpx.Request) -> httpx.Response:
        if mode == "auth":
            return httpx.Response(401, json={"error": {"message": "Invalid token nvapi-redacted-999"}})
        if mode == "model":
            return httpx.Response(404, json={"error": {"message": "Model not found for nvapi-redacted-999"}})
        raise httpx.ReadTimeout("timed out", request=request)

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_http_client] = lambda: mock_http
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            r_auth = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-redacted-999"},
                json={"target": "nim", "model": "nvidia/nemotron-3.5-lightning-30b-a3b", "messages": [{"role": "user", "content": "a"}]},
            )
            mode = "model"
            r_model = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-redacted-999"},
                json={"target": "nim", "model": "nvidia/missing-model", "messages": [{"role": "user", "content": "b"}]},
            )
            mode = "timeout"
            r_timeout = await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-redacted-999"},
                json={"target": "nim", "model": "nvidia/nemotron-3.5-lightning-30b-a3b", "messages": [{"role": "user", "content": "c"}]},
            )
    finally:
        await mock_http.aclose()

    for response in (r_auth, r_model, r_timeout):
        assert "nvapi-redacted-999" not in response.text

    e_auth = next(e for e in _parse_sse(r_auth.text) if e["type"] == "error")
    e_model = next(e for e in _parse_sse(r_model.text) if e["type"] == "error")
    e_timeout = next(e for e in _parse_sse(r_timeout.text) if e["type"] == "error")

    assert e_auth["error_code"] == "AUTH_INVALID"
    assert "[REDACTED]" in e_auth["message"]
    assert e_model["error_code"] == "MODEL_UNAVAILABLE"
    assert "[REDACTED]" in e_model["message"]
    assert e_timeout["error_code"] == "UPSTREAM_TIMEOUT"


@pytest.mark.asyncio
async def test_metrics_summary_and_reset() -> None:
    call_count = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal call_count
        call_count += 1
        url = str(request.url)
        if call_count == 1:
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                stream=_SSEStream(
                    [
                        'data: {"choices":[{"delta":{"content":"fast answer"},"finish_reason":"stop"}]}',
                        'data: {"usage":{"completion_tokens":20}}',
                        "data: [DONE]",
                    ]
                ),
            )
        if call_count == 2:
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                stream=_SSEStream(
                    [
                        'data: {"choices":[{"delta":{"reasoning_content":"stuck thinking"},"finish_reason":"length"}]}',
                        "data: [DONE]",
                    ]
                ),
            )
        if url == "https://integrate.api.nvidia.com/v1/chat/completions":
            return httpx.Response(429, json={"error": {"message": "rate limited"}})
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            stream=_SSEStream(
                [
                    'data: {"choices":[{"delta":{"content":"secondary ok"},"finish_reason":"stop"}]}',
                    "data: [DONE]",
                ]
            ),
        )

    mock_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_http_client] = lambda: mock_http
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-secret-metrics-key"},
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3.5-lightning-30b-a3b",
                    "messages": [{"role": "user", "content": "CONFIDENTIAL_PROMPT_TEXT"}],
                },
            )
            await client.post(
                "/api/nim/chat",
                headers={"X-NIM-API-Key": "nvapi-secret-metrics-key"},
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3-ultra-550b-a55b",
                    "messages": [{"role": "user", "content": "CONFIDENTIAL_PROMPT_TEXT_2"}],
                },
            )
            await client.post(
                "/api/nim/chat",
                headers={
                    "X-NIM-API-Key": "nvapi-secret-metrics-key",
                    "X-Secondary-API-Key": "gsk-secret-metrics-key",
                },
                json={
                    "target": "nim",
                    "model": "nvidia/nemotron-3.5-lightning-30b-a3b",
                    "messages": [{"role": "user", "content": "fallback trigger"}],
                    "auto_fallback_on_429": True,
                    "secondary_provider": {
                        "name": "Groq",
                        "base_url": "https://api.groq.com/openai/v1",
                        "model": "llama-3.3-70b-versatile",
                    },
                },
            )

            summary_resp = await client.get("/api/metrics/summary")
            assert summary_resp.status_code == 200
            raw_summary = summary_resp.text
            assert "CONFIDENTIAL_PROMPT_TEXT" not in raw_summary
            assert "nvapi-secret-metrics-key" not in raw_summary
            assert "gsk-secret-metrics-key" not in raw_summary

            summary = summary_resp.json()
            assert summary["total_runs"] == 3
            assert summary["successful_runs"] == 3
            assert summary["error_runs"] == 0
            assert summary["p50_ttft_ms"] is not None
            assert summary["p95_ttft_ms"] is not None
            assert summary["mean_tokens_per_sec"] is not None
            assert summary["rate_limited_429_count"] == 1
            assert summary["fallback_count"] == 1
            assert summary["truncation_count"] == 1
            assert len(summary["per_model"]) == 3

            reset_resp = await client.post("/api/metrics/reset")
            assert reset_resp.status_code == 200
            assert reset_resp.json() == {"status": "ok", "reset": True}

            after_reset = (await client.get("/api/metrics/summary")).json()
            assert after_reset["total_runs"] == 0
            assert after_reset["per_model"] == []
    finally:
        await mock_http.aclose()
