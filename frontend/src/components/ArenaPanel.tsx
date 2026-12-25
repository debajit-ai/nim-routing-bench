import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  XCircle,
} from 'lucide-react';
import { CURATED_MODELS } from '../data/presets';
import type {
  NimModel,
  PanelState,
  PanelTarget,
  SecondaryProviderConfig,
} from '../types';
import { OutputRenderer } from './OutputRenderer';
import { TelemetryVisuals } from './TelemetryVisuals';

interface ArenaPanelProps {
  label: string;
  allowTargetSwitch?: boolean;
  state: PanelState;
  liveModels: NimModel[];
  secondaryConfig: SecondaryProviderConfig;
  secondaryApiKeyPresent: boolean;
  validateJson: boolean;
  onTargetChange?: (target: PanelTarget) => void;
  onModelChange: (model: string) => void;
}

function shortModelLabel(modelId: string): string {
  const curated = CURATED_MODELS.find((m) => m.id === modelId);
  if (curated) return curated.shortName;
  const parts = modelId.split('/');
  return parts[parts.length - 1] || modelId;
}

function fmtDurationMs(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)}ms`;
}

export function ArenaPanel({
  label,
  allowTargetSwitch = false,
  state,
  liveModels,
  secondaryConfig,
  secondaryApiKeyPresent,
  validateJson,
  onTargetChange,
  onModelChange,
}: ArenaPanelProps) {
  const [thinkingOpen, setThinkingOpen] = useState(true);
  const [autoCollapseThinking, setAutoCollapseThinking] = useState(true);
  const autoCollapsedRef = useRef(false);

  useEffect(() => {
    if (state.status === 'streaming' && !state.content) {
      autoCollapsedRef.current = false;
      setThinkingOpen(true);
    }
  }, [state.status, state.requestId, state.content]);

  useEffect(() => {
    if (
      autoCollapseThinking &&
      !autoCollapsedRef.current &&
      state.reasoningContent.length > 0 &&
      state.content.length > 0
    ) {
      autoCollapsedRef.current = true;
      setThinkingOpen(false);
    }
  }, [autoCollapseThinking, state.reasoningContent.length, state.content.length]);

  const curatedIds = useMemo(() => new Set(CURATED_MODELS.map((m) => m.id)), []);
  const extraLiveModels = useMemo(
    () => liveModels.filter((m) => !curatedIds.has(m.id)),
    [liveModels, curatedIds],
  );

  const displayTimeS =
    state.status === 'streaming' ? state.elapsedLiveS : state.totalTimeS;

  const liveReasoningTok =
    state.status === 'done'
      ? state.reasoningTokens
      : state.reasoningContent.length > 0
        ? Math.max(1, Math.round(state.reasoningContent.length / 4))
        : 0;
  const liveAnswerTok =
    state.status === 'done'
      ? state.answerTokens
      : state.content.length > 0
        ? Math.max(1, Math.round(state.content.length / 4))
        : 0;
  const liveTotalTok =
    state.status === 'done' ? state.totalTokens : liveReasoningTok + liveAnswerTok;

  const displayTps =
    state.status === 'done'
      ? state.tokensPerSec
      : state.status === 'streaming' && state.elapsedLiveS > 0.05 && liveTotalTok > 0
        ? Math.round((liveTotalTok / state.elapsedLiveS) * 10) / 10
        : 0;

  const traceHops = useMemo(() => {
    const byHop = new Map<number, (typeof state.routeEvents)[number]>();
    for (const ev of state.routeEvents) {
      byHop.set(ev.hop, ev);
    }
    return Array.from(byHop.values()).sort((a, b) => a.hop - b.hop);
  }, [state.routeEvents]);

  const topAccentColor =
    state.status === 'streaming'
      ? 'bg-[#9EFF00] shadow-[0_0_10px_rgba(158,255,0,0.65)]'
      : state.fallbackTriggered || state.target === 'secondary'
        ? 'bg-[#00E5FF]'
        : 'bg-[#76B900]';

  const statusBadge = () => {
    if (state.status === 'streaming') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#76B900]/75 bg-[#76B900]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#9EFF00] shadow-[0_0_10px_rgba(118,185,0,0.3)]">
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#9EFF00] opacity-80" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#9EFF00]" />
          </span>
          STREAMING
        </span>
      );
    }
    if (state.httpStatus === 200) {
      return (
        <span
          className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 font-mono text-[10px] font-semibold ${
            state.fallbackTriggered
              ? 'border-[#00E5FF]/55 bg-[#00E5FF]/12 text-[#00E5FF]'
              : 'border-[#76B900]/65 bg-[#76B900]/15 text-[#9EFF00] shadow-[0_0_10px_rgba(118,185,0,0.25)]'
          }`}
        >
          200 OK
        </span>
      );
    }
    if (state.httpStatus === 429) {
      return (
        <span className="inline-flex items-center rounded-[2px] border border-[#FFB800]/55 bg-[#FFB800]/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#FFB800]">
          429 RATE LIMIT
        </span>
      );
    }
    if (state.httpStatus && state.httpStatus >= 400) {
      return (
        <span className="inline-flex items-center rounded-[2px] border border-[#FF3B3B]/55 bg-[#FF3B3B]/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#FF3B3B]">
          HTTP {state.httpStatus}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[#1E261E] bg-[#101410] px-2 py-0.5 font-mono text-[10px] text-[#7A8A7A]">
        IDLE
      </span>
    );
  };

  return (
    <div
      className={`hud-surface flex min-h-[560px] flex-col overflow-hidden rounded-[4px] transition ${
        state.status === 'streaming' ? 'hud-streaming-panel' : ''
      }`}
    >
      {/* Top 2px NVIDIA Green Precision Accent Strip */}
      <div className={`h-[2px] w-full transition-colors ${topAccentColor}`} />

      {/* Header with Micro Corner Brackets */}
      <div className="relative border-b border-[#1E261E] bg-[#0C100C] p-3">
        <span className="pointer-events-none absolute left-1.5 top-1.5 h-2 w-2 border-l border-t border-[#76B900]/60" />
        <span className="pointer-events-none absolute right-1.5 top-1.5 h-2 w-2 border-r border-t border-[#76B900]/60" />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-[2px] border border-[#1E261E] bg-[#101410] px-2 py-0.5 font-mono text-[11px] font-bold tracking-[0.12em] text-white">
              {label}
            </span>
            {allowTargetSwitch && onTargetChange ? (
              <div className="inline-flex rounded-[2px] border border-[#1E261E] bg-[#050705] p-0.5 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => onTargetChange('nim')}
                  className={`rounded-[2px] px-2 py-0.5 transition ${
                    state.target === 'nim'
                      ? 'bg-[#76B900]/20 text-[#9EFF00]'
                      : 'text-[#7A8A7A] hover:text-zinc-200'
                  }`}
                >
                  NVIDIA NIM
                </button>
                <button
                  type="button"
                  onClick={() => onTargetChange('secondary')}
                  className={`rounded-[2px] px-2 py-0.5 transition ${
                    state.target === 'secondary'
                      ? 'bg-[#00E5FF]/15 text-[#00E5FF]'
                      : 'text-[#7A8A7A] hover:text-zinc-200'
                  }`}
                >
                  {secondaryConfig.name || 'Secondary'}
                </button>
              </div>
            ) : (
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#76B900]">
                NVIDIA NIM
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {statusBadge()}
            {state.fallbackTriggered && (
              <span className="inline-flex items-center gap-1 rounded-[2px] border border-[#00E5FF]/60 bg-[#00E5FF]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#00E5FF]">
                <GitBranch className="h-3 w-3" />
                429 Fallback
              </span>
            )}
            {state.truncated && (
              <span className="inline-flex items-center gap-1 rounded-[2px] border border-[#FFB800]/60 bg-[#FFB800]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#FFB800]">
                <AlertOctagon className="h-3 w-3" />
                TRUNCATED
              </span>
            )}
            {validateJson && state.jsonValidation && (
              <span
                title={state.jsonValidation.reason ?? 'Strict JSON parsed cleanly'}
                className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 font-mono text-[10px] font-bold ${
                  state.jsonValidation.valid
                    ? 'border-[#76B900]/75 bg-[#76B900]/20 text-[#9EFF00] shadow-[0_0_10px_rgba(118,185,0,0.28)]'
                    : 'border-[#FF3B3B]/65 bg-[#FF3B3B]/15 text-[#FF3B3B]'
                }`}
              >
                {state.jsonValidation.valid ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <XCircle className="h-3 w-3" />
                )}
                JSON {state.jsonValidation.valid ? 'PASS' : 'FAIL'}
              </span>
            )}
          </div>
        </div>

        {/* Model Selector: 3-Col Quick Select + Live Catalog Dropdown */}
        {state.target === 'nim' ? (
          <div className="mt-2.5 space-y-2">
            <div className="grid grid-cols-3 gap-1.5">
              {CURATED_MODELS.map((m) => {
                const selected = state.selectedModel === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onModelChange(m.id)}
                    title={`${m.id} — ${m.role}`}
                    className={`rounded-[3px] border px-2 py-1.5 text-left transition ${
                      selected
                        ? 'border-[#76B900] bg-[#76B900]/14 text-white shadow-[0_0_10px_rgba(118,185,0,0.18)]'
                        : 'border-[#1E261E] bg-[#101410] text-[#8E9E8E] hover:border-[#2F3D2F] hover:text-zinc-100'
                    }`}
                  >
                    <div className="truncate font-mono text-[11px] font-semibold leading-tight">
                      {m.shortName}
                    </div>
                    <div className="truncate text-[9px] text-[#6E7D6E]">{m.role}</div>
                  </button>
                );
              })}
            </div>

            <select
              value={state.selectedModel}
              onChange={(e) => onModelChange(e.target.value)}
              aria-label={`${label} Model Selector`}
              className="h-8 w-full rounded-[3px] border border-[#1E261E] bg-[#101410] px-2.5 font-mono text-xs text-white focus:border-[#76B900] focus:outline-none"
            >
              <optgroup label="Curated Quick-Select (NVIDIA NIM)">
                {CURATED_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} ({m.role})
                  </option>
                ))}
              </optgroup>
              {extraLiveModels.length > 0 && (
                <optgroup label={`Live Models from /api/nim/models (${extraLiveModels.length})`}>
                  {extraLiveModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        ) : (
          <div className="mt-2.5 rounded-[3px] border border-[#00E5FF]/35 bg-[#00E5FF]/5 px-2.5 py-2 font-mono text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[#00E5FF]">
                {secondaryConfig.name || 'Secondary'} ·{' '}
                {secondaryConfig.model || '(no model configured)'}
              </span>
              {!secondaryApiKeyPresent && (
                <span className="shrink-0 text-[10px] text-[#FFB800]">API key missing</span>
              )}
            </div>
            <div className="mt-0.5 truncate text-[10px] text-[#7A8A7A]">
              {secondaryConfig.base_url || 'Configure Secondary provider in the top bar'}
            </div>
          </div>
        )}
      </div>

      {/* Circuit-Pipeline Route Trace Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E261E] bg-[#060806] px-3 py-1.5 font-mono text-[10px]">
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#1E261E] bg-[#101410] px-1.5 py-0.5 text-[#98A898]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#76B900]" />
            Proxy
          </span>

          {traceHops.length > 0 ? (
            traceHops.map((hop) => {
              const isFallback = hop.stage === 'fallback';
              const nodeColor =
                hop.status === 'ok'
                  ? isFallback
                    ? 'bg-[#00E5FF]'
                    : 'bg-[#9EFF00]'
                  : hop.status === 'rate_limited'
                    ? 'bg-[#FFB800]'
                    : hop.status === 'error'
                      ? 'bg-[#FF3B3B]'
                      : 'bg-[#76B900] animate-pulse';

              const pillStyle =
                hop.status === 'ok'
                  ? isFallback
                    ? 'border-[#00E5FF]/50 bg-[#00E5FF]/10 text-[#00E5FF]'
                    : 'border-[#76B900]/50 bg-[#76B900]/12 text-[#9EFF00]'
                  : hop.status === 'rate_limited'
                    ? 'border-[#FFB800]/50 bg-[#FFB800]/10 text-[#FFB800]'
                    : hop.status === 'error'
                      ? 'border-[#FF3B3B]/50 bg-[#FF3B3B]/10 text-[#FF3B3B]'
                      : 'border-[#76B900]/40 bg-[#101410] text-zinc-200';

              return (
                <span key={hop.hop} className="inline-flex items-center gap-1">
                  <span className="h-px w-2.5 bg-[#2A362A]" />
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-[2px] border px-1.5 py-0.5 ${pillStyle}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${nodeColor}`} />
                    <span>
                      {isFallback ? `Fallback (${hop.provider_name})` : hop.provider_name}
                    </span>
                    <span className="text-[#6E7D6E]">·</span>
                    <span className="max-w-[120px] truncate">{shortModelLabel(hop.model)}</span>
                    {hop.http_status && (
                      <span className="font-semibold tabular-nums">{hop.http_status}</span>
                    )}
                    {hop.latency_ms !== null && (
                      <span className="text-[9px] opacity-75 tabular-nums">
                        {Math.round(hop.latency_ms)}ms
                      </span>
                    )}
                  </span>
                </span>
              );
            })
          ) : (
            <span className="inline-flex items-center gap-1 text-[#687868]">
              <span className="h-px w-2.5 bg-[#1E261E]" />
              <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#1A211A] bg-[#0A0D0A] px-1.5 py-0.5">
                <span className="h-1.5 w-1.5 rounded-full bg-[#3A4A3A]" />
                {state.target === 'nim'
                  ? `NIM · ${shortModelLabel(state.selectedModel)}`
                  : `${secondaryConfig.name || 'Secondary'} · ${shortModelLabel(secondaryConfig.model || 'unconfigured')}`}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 tabular-nums">
          {state.finishReason && (
            <span
              className={`rounded-[2px] border px-1.5 py-0.5 ${
                state.truncated
                  ? 'border-[#FFB800]/50 bg-[#FFB800]/10 text-[#FFB800]'
                  : 'border-[#1E261E] bg-[#101410] text-zinc-200'
              }`}
            >
              finish:{state.finishReason}
            </span>
          )}
          {state.status === 'done' && (
            <span
              title={
                state.usageSource === 'upstream'
                  ? 'Exact token counts from upstream stream_options usage'
                  : 'Estimated token counts (char/4 fallback)'
              }
              className="rounded-[2px] border border-[#1E261E] bg-[#101410] px-1.5 py-0.5 text-[#7A8A7A]"
            >
              {state.usageSource === 'upstream' ? 'usage:real' : 'usage:est'}
            </span>
          )}
          {state.requestId && (
            <span className="rounded-[2px] border border-[#1E261E] bg-[#101410] px-1.5 py-0.5 text-[#6E7D6E]">
              {state.requestId}
            </span>
          )}
        </div>
      </div>

      {/* Hardware-Instrumentation 5-Column KPI Strip */}
      <div className="grid grid-cols-2 gap-px border-b border-[#1E261E] bg-[#1E261E] sm:grid-cols-5">
        <div className="bg-[#0A0D0A] px-2.5 py-2">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
            TTFT
          </div>
          <div className="mt-0.5 font-mono text-lg xl:text-xl font-semibold tabular-nums leading-tight text-[#9EFF00]">
            {state.ttftMs !== null ? (
              <>
                {Math.round(state.ttftMs)}
                <span className="ml-1 text-[11px] font-normal text-[#6E7D6E]">ms</span>
              </>
            ) : (
              <span className="text-[#4B584B]">—</span>
            )}
          </div>
        </div>

        <div className="bg-[#0A0D0A] px-2.5 py-2">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
            First Ans
          </div>
          <div className="mt-0.5 font-mono text-lg xl:text-xl font-semibold tabular-nums leading-tight text-white">
            {state.firstAnswerMs !== null ? (
              <>
                {Math.round(state.firstAnswerMs)}
                <span className="ml-1 text-[11px] font-normal text-[#6E7D6E]">ms</span>
              </>
            ) : (
              <span className="text-[#4B584B]">—</span>
            )}
          </div>
        </div>

        <div className="bg-[#0A0D0A] px-2.5 py-2">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
            Total
          </div>
          <div className="mt-0.5 font-mono text-lg xl:text-xl font-semibold tabular-nums leading-tight text-white">
            {displayTimeS > 0 ? (
              <>
                {displayTimeS.toFixed(2)}
                <span className="ml-0.5 text-[11px] font-normal text-[#6E7D6E]">s</span>
              </>
            ) : (
              <span className="text-[#4B584B]">—</span>
            )}
          </div>
        </div>

        <div className="bg-[#0A0D0A] px-2.5 py-2">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
            Throughput
          </div>
          <div
            className={`mt-0.5 font-mono text-lg xl:text-xl font-semibold tabular-nums leading-tight ${
              state.fallbackTriggered ? 'text-[#00E5FF]' : 'text-[#9EFF00]'
            }`}
          >
            {displayTps > 0 ? (
              <>
                {displayTps.toFixed(1)}
                <span className="ml-1 text-[11px] font-normal text-[#6E7D6E]">tok/s</span>
              </>
            ) : (
              <span className="text-[#4B584B]">—</span>
            )}
          </div>
        </div>

        <div className="col-span-2 bg-[#0A0D0A] px-2.5 py-2 sm:col-span-1">
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
            Avg ITL
          </div>
          <div className="mt-0.5 font-mono text-lg xl:text-xl font-semibold tabular-nums leading-tight text-zinc-200">
            {state.itlMs !== null ? (
              <>
                {state.itlMs.toFixed(1)}
                <span className="ml-1 text-[11px] font-normal text-[#6E7D6E]">ms</span>
              </>
            ) : (
              <span className="text-[#4B584B]">—</span>
            )}
          </div>
        </div>
      </div>

      {/* Zero-Dependency Pure-SVG Telemetry Visuals */}
      <TelemetryVisuals
        status={state.status}
        ttftMs={state.ttftMs}
        reasoningMs={state.reasoningMs}
        generationMs={state.generationMs}
        totalMs={state.totalMs}
        elapsedLiveS={state.elapsedLiveS}
        reasoningTokens={liveReasoningTok}
        answerTokens={liveAnswerTok}
        totalTokens={liveTotalTok}
        tpsHistory={state.tpsHistory}
        currentTps={displayTps}
      />

      {/* Explicit Truncation Diagnostic Banner */}
      {state.truncated && (
        <div className="flex items-start gap-2 border-b border-[#FFB800]/45 bg-[#FFB800]/10 px-3 py-2 font-mono text-[11px] text-[#FFE08A]">
          <AlertOctagon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FFB800]" />
          <div>
            <span className="font-bold text-[#FFB800]">
              TRUNCATED AT MAX_TOKENS ({state.maxTokens}):
            </span>{' '}
            {state.truncationStage === 'reasoning'
              ? 'Reasoning exhausted the token budget before emitting a final answer — increase Max Tok or switch Thinking: OFF.'
              : 'Answer generation hit the token ceiling (finish_reason=length) — increase Max Tok for the complete response.'}
          </div>
        </div>
      )}

      {/* Fallback / Routing Notice Banner */}
      {state.noticeMessage && (
        <div className="flex items-start gap-2 border-b border-[#00E5FF]/35 bg-[#00E5FF]/8 px-3 py-2 font-mono text-[11px] text-[#C8F8FF]">
          <GitBranch className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00E5FF]" />
          <span className="break-words">{state.noticeMessage}</span>
        </div>
      )}

      {/* Standardized Error Taxonomy Banner */}
      {state.errorMessage && (
        <div className="flex items-start gap-2 border-b border-[#FF3B3B]/45 bg-[#FF3B3B]/10 px-3 py-2 font-mono text-[11px] text-red-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF3B3B]" />
          <div className="flex flex-wrap items-center gap-1.5 break-words">
            {state.errorCode && (
              <span className="rounded-[2px] border border-[#FF3B3B]/55 bg-[#FF3B3B]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#FF3B3B]">
                {state.errorCode}
              </span>
            )}
            {state.retryAfterSeconds !== null && (
              <span className="rounded-[2px] border border-[#FFB800]/45 bg-[#FFB800]/15 px-1.5 py-0.5 text-[10px] tabular-nums text-[#FFB800]">
                Retry-After: {state.retryAfterSeconds}s
              </span>
            )}
            <span>{state.errorMessage}</span>
          </div>
        </div>
      )}

      {/* Main Output & Monochrome Titanium Reasoning Drawer */}
      <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {state.reasoningContent && (
          <div className="overflow-hidden rounded-[3px] border border-[#1E261E] bg-[#0C100C]">
            <div className="flex items-center justify-between gap-2 bg-[#101410] px-3 py-1.5 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => setThinkingOpen((v) => !v)}
                className="flex items-center gap-1.5 text-left text-zinc-200 hover:text-white"
              >
                {thinkingOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#7A8A7A]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#7A8A7A]" />
                )}
                <Brain className="h-3.5 w-3.5 text-[#76B900]" />
                <span className="uppercase tracking-[0.1em] text-[10px] text-zinc-200">
                  Thinking / Reasoning
                </span>
                {state.status === 'streaming' && !state.content && (
                  <span className="ml-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[#9EFF00]" />
                )}
              </button>

              <div className="flex items-center gap-2.5 text-[10px] tabular-nums text-[#7A8A7A]">
                <span>
                  {liveReasoningTok} tok
                  {state.reasoningMs > 0 && ` · ${fmtDurationMs(state.reasoningMs)}`}
                </span>
                <label
                  className="flex cursor-pointer items-center gap-1 text-[#7A8A7A] hover:text-zinc-200 select-none"
                  title="Automatically collapse reasoning once answer tokens begin streaming"
                >
                  <input
                    type="checkbox"
                    checked={autoCollapseThinking}
                    onChange={(e) => setAutoCollapseThinking(e.target.checked)}
                    className="h-3 w-3 accent-[#76B900]"
                  />
                  <span>Auto-collapse</span>
                </label>
              </div>
            </div>
            {thinkingOpen && (
              <div className="max-h-52 overflow-y-auto border-t border-[#1E261E] bg-[#070907] px-3 py-2 font-mono text-xs leading-relaxed text-[#9AA89A] whitespace-pre-wrap">
                {state.reasoningContent}
              </div>
            )}
          </div>
        )}

        <OutputRenderer
          content={state.content}
          status={state.status}
          fallbackTriggered={state.fallbackTriggered}
        />

        {validateJson && state.jsonValidation && !state.jsonValidation.valid && (
          <div className="rounded-[3px] border border-[#FF3B3B]/45 bg-[#FF3B3B]/10 px-3 py-1.5 font-mono text-[11px] text-red-300">
            JSON Validation Failed: {state.jsonValidation.reason}
          </div>
        )}
      </div>
    </div>
  );
}
