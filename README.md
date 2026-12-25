# NIM Routing Bench

A standalone, mission-control developer benchmarking and routing telemetry console for NVIDIA NIM hosted endpoints (`https://integrate.api.nvidia.com/v1`), built for side-by-side latency profiling, reasoning-budget inspection, and HTTP `429` automatic fallback verification.

> **Non-Commercial Prototyping Notice:** Free hosted endpoints available through `build.nvidia.com` (`https://integrate.api.nvidia.com/v1`) are intended for **non-commercial prototyping and evaluation only**. Review NVIDIA's API catalog terms before deploying to production.

---

## System Architecture

```text
+-----------------------------------------------------------------------------+
|  Browser Console (/frontend — React + Vite + TypeScript + Tailwind + SVG)   |
|  • Single-line config bar (sessionStorage-only keys) + System/Catalog drawer|
|  • Dual Side-by-Side Arena + Delta Pill + Pure-SVG Phase & Sparkline Charts |
|  • Collapsible Benchmark Ledger (Run History | Session Metrics | Burst 5x)  |
+--------------------------------------+--------------------------------------+
                                       |  /api/*  (SSE + JSON, X-Request-ID)
                                       v
+-----------------------------------------------------------------------------+
|  Pooled Inference Gateway (/backend — FastAPI + Lifespan HTTPX Pool)        |
|  • Shared keep-alive httpx.AsyncClient (no per-call TLS TTFT distortion)    |
|  • Granular timing: TTFT, First Answer, Reasoning vs Gen ms, Avg ITL        |
|  • stream_options include_usage (w/ graceful 400 retry) + finish_reason     |
|  • Explicit truncation diagnosis (reasoning vs answer budget exhaustion)    |
|  • Standardized error taxonomy + live route_event hop trace + redaction     |
|  • Rolling in-memory /api/metrics/summary (P50/P95 TTFT, zero prompts/keys) |
+---------------------+------------------------------------+------------------+
                      | Primary (Bearer X-NIM-API-Key)     | Auto-Fallback on HTTP 429
                      v                                    v
        +----------------------------+       +--------------------------------+
        |  NVIDIA NIM Hosted API     |       |  Secondary OpenAI-Compatible   |
        |  integrate.api.nvidia.com  |       |  (Groq / OpenRouter / Custom)  |
        +----------------------------+       +--------------------------------+
```

---

## Engineering Highlights

- **Pooled Connection Lifespan:** FastAPI `lifespan` manages a shared keep-alive `httpx.AsyncClient` (`max_connections=64`, `max_keepalive_connections=20`) so repeated runs measure true inference latency rather than cold TCP/TLS handshakes.
- **High-Precision Telemetry & Usage Accounting:** Every request receives a unique `X-Request-ID` header and streams `route_event`, `meta`, `reasoning`, `content`, `rate_limit`, `error`, and `done` SSE frames with `ttft_ms`, `first_answer_ms`, `reasoning_ms`, `generation_ms`, `itl_ms`, `total_ms`, `reasoning_tokens`, `answer_tokens`, `total_tokens`, `tokens_per_sec`, and `finish_reason`.
- **Thinking Budget & Truncation Diagnostics:** Toggle `Thinking: ON / OFF` (`chat_template_kwargs: {"enable_thinking": false}` forwarded exclusively to NVIDIA NIM when OFF). When `finish_reason == "length"`, the gateway emits `truncated: true` and `truncation_stage: "reasoning" | "answer"` so you immediately see whether thinking exhausted `max_tokens`.
- **Zero-Dependency Mission-Control Visuals:** Pure-SVG latency phase breakdown bars, real-time streaming throughput sparklines, reasoning-vs-answer token split bars, lightweight JSON syntax highlighting, side-by-side speedup delta banners, and one-click **Copy Markdown Table** / **Export JSON** from the Benchmark Ledger.
- **Strict Secret Hygiene:** User keys (`X-NIM-API-Key`, `X-Secondary-API-Key`) live exclusively in browser memory / `sessionStorage`, are never written to disk or logged to console, are redacted from all upstream error/trace messages, and are never stored in `/api/metrics/summary`.

---

## Curated Quick-Select NVIDIA NIM Models

| Model ID | Tier / Role |
| --- | --- |
| `nvidia/nemotron-3.5-lightning-30b-a3b` | Fast Agentic / Routing |
| `nvidia/nemotron-3.5-super-vl-120b-a12b` | MoE Reasoning & Coding |
| `nvidia/nemotron-3-ultra-550b-a55b` | Frontier Deep Reasoning |

Click **Test Connection** to populate the searchable **Catalog & Sys** slide-over drawer with every live model returned by `GET /api/nim/models`.

---

## Quick Start (Windows PowerShell)

### 1. Start the Backend Gateway (`http://127.0.0.1:8000`)

```powershell
# From the repository root (uses the project .venv)
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Start the Frontend Console (`http://localhost:5173`)

```powershell
cd frontend
npm run dev
```

Vite proxies `/api/*` automatically to `http://127.0.0.1:8000`.

### 3. Run the Standalone CLI Benchmark (`Thinking ON vs. OFF`)

```powershell
$env:NVIDIA_API_KEY="nvapi-your-key-here"

# Benchmark Thinking ON vs. OFF on the same prompts (prints Markdown summary + speedup delta)
.\.venv\Scripts\python.exe scripts\benchmark_nim.py --thinking both

# Target specific models with custom token ceiling
.\.venv\Scripts\python.exe scripts\benchmark_nim.py `
  --models nvidia/nemotron-3.5-lightning-30b-a3b nvidia/nemotron-3.5-super-vl-120b-a12b `
  --thinking both `
  --max-tokens 4096
```

### 4. Run Automated Verification

```powershell
# Backend test suite (12 async tests)
.\.venv\Scripts\python.exe -m pytest backend\tests\test_api.py -v

# Frontend TypeScript check & production build
cd frontend
npx tsc --noEmit
npm run build
```

---

## Backend API Surface

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | Health check + pooled HTTPX client status (`X-Request-ID` header attached). |
| `GET /api/nim/models` | Requires `X-NIM-API-Key`; proxies to `https://integrate.api.nvidia.com/v1/models`. |
| `POST /api/nim/chat` | SSE streaming gateway with `route_event`, `reasoning`/`content` separation, truncation diagnostics, and HTTP `429` auto-fallback. |
| `GET /api/metrics/summary` | Rolling in-memory session telemetry (P50/P95 TTFT, mean tok/s, 429/fallback/truncation counts, per-model breakdown; zero prompts or keys). |
| `POST /api/metrics/reset` | Resets the rolling in-memory session metrics store. |
