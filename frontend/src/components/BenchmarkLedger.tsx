import { useState } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Flame,
  GitBranch,
  History,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { downloadLedgerJson, formatLedgerMarkdown } from '../lib/exportUtils';
import type { BurstCallResult, LedgerRunEntry, MetricsSummary } from '../types';

export type LedgerTab = 'history' | 'metrics' | 'burst';

interface BenchmarkLedgerProps {
  open: boolean;
  onToggleOpen: () => void;
  activeTab: LedgerTab;
  onTabChange: (tab: LedgerTab) => void;
  runs: LedgerRunEntry[];
  onClearRuns: () => void;
  metrics: MetricsSummary | null;
  metricsLoading: boolean;
  onRefreshMetrics: () => void;
  onResetMetrics: () => void;
  burstResults: BurstCallResult[];
  isBurstRunning: boolean;
  burstTargetModel: string;
}

export function BenchmarkLedger({
  open,
  onToggleOpen,
  activeTab,
  onTabChange,
  runs,
  onClearRuns,
  metrics,
  metricsLoading,
  onRefreshMetrics,
  onResetMetrics,
  burstResults,
  isBurstRunning,
  burstTargetModel,
}: BenchmarkLedgerProps) {
  const [copiedMd, setCopiedMd] = useState(false);

  const handleCopyMarkdown = async () => {
    if (runs.length === 0) return;
    await navigator.clipboard.writeText(formatLedgerMarkdown(runs));
    setCopiedMd(true);
    window.setTimeout(() => setCopiedMd(false), 1800);
  };

  const burstOk = burstResults.filter((r) => r.status === 'ok').length;
  const burst429 = burstResults.filter((r) => r.rateLimited).length;
  const burstFallback = burstResults.filter((r) => r.fallbackTriggered).length;

  return (
    <section className="hud-surface overflow-hidden rounded-[4px]">
      {/* Ledger Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E261E] bg-[#0C100C] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleOpen}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#1E261E] bg-[#101410] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-white transition hover:border-[#76B900]/60"
          >
            {open ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#76B900]" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-[#76B900]" />
            )}
            Benchmark Ledger
          </button>

          <div className="inline-flex rounded-[3px] border border-[#1E261E] bg-[#050705] p-0.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => {
                onTabChange('history');
                if (!open) onToggleOpen();
              }}
              className={`inline-flex items-center gap-1.5 rounded-[2px] px-2.5 py-1 transition ${
                activeTab === 'history'
                  ? 'bg-[#76B900]/20 text-[#9EFF00]'
                  : 'text-[#7A8A7A] hover:text-zinc-200'
              }`}
            >
              <History className="h-3 w-3" />
              Run History
              <span className="tabular-nums opacity-75">({runs.length})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onTabChange('metrics');
                if (!open) onToggleOpen();
              }}
              className={`inline-flex items-center gap-1.5 rounded-[2px] px-2.5 py-1 transition ${
                activeTab === 'metrics'
                  ? 'bg-[#76B900]/20 text-[#9EFF00]'
                  : 'text-[#7A8A7A] hover:text-zinc-200'
              }`}
            >
              <BarChart3 className="h-3 w-3" />
              Session Metrics
              {metrics && <span className="tabular-nums opacity-75">({metrics.total_runs})</span>}
            </button>

            <button
              type="button"
              onClick={() => {
                onTabChange('burst');
                if (!open) onToggleOpen();
              }}
              className={`inline-flex items-center gap-1.5 rounded-[2px] px-2.5 py-1 transition ${
                activeTab === 'burst'
                  ? 'bg-[#76B900]/20 text-[#9EFF00]'
                  : 'text-[#7A8A7A] hover:text-zinc-200'
              }`}
            >
              {isBurstRunning ? (
                <Loader2 className="h-3 w-3 animate-spin text-[#9EFF00]" />
              ) : (
                <Flame className="h-3 w-3" />
              )}
              Burst Telemetry
              {burstResults.length > 0 && (
                <span className="tabular-nums opacity-75">({burstResults.length})</span>
              )}
            </button>
          </div>
        </div>

        {/* Context-Aware Export & Utility Actions */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
          {activeTab === 'history' && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                disabled={runs.length === 0}
                className="inline-flex items-center gap-1.5 rounded-[3px] bg-[#76B900] px-2.5 py-1 font-sans text-[11px] font-bold text-black shadow-[0_0_10px_rgba(118,185,0,0.28)] transition hover:bg-[#8CD400] disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none"
              >
                {copiedMd ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedMd ? 'Copied Markdown' : 'Copy Markdown Table'}
              </button>
              <button
                type="button"
                onClick={() => downloadLedgerJson(runs)}
                disabled={runs.length === 0}
                className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#1E261E] bg-[#101410] px-2.5 py-1 text-zinc-200 transition hover:border-[#76B900]/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Download className="h-3 w-3 text-[#76B900]" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={onClearRuns}
                disabled={runs.length === 0}
                title="Clear local run history"
                className="inline-flex items-center gap-1 rounded-[3px] border border-[#1E261E] bg-[#101410] px-2 py-1 text-[#7A8A7A] transition hover:border-[#FF3B3B]/50 hover:text-[#FF3B3B] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </>
          )}

          {activeTab === 'metrics' && (
            <>
              <button
                type="button"
                onClick={onRefreshMetrics}
                disabled={metricsLoading}
                className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#1E261E] bg-[#101410] px-2.5 py-1 text-zinc-200 hover:border-[#76B900]/60 hover:text-white"
              >
                <RefreshCw className={`h-3 w-3 text-[#76B900] ${metricsLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={onResetMetrics}
                className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#1E261E] bg-[#101410] px-2.5 py-1 text-[#7A8A7A] hover:border-[#FF3B3B]/50 hover:text-[#FF3B3B]"
              >
                <Trash2 className="h-3 w-3" />
                Reset Session
              </button>
            </>
          )}

          {activeTab === 'burst' && burstResults.length > 0 && (
            <div className="flex items-center gap-1.5 text-[10px] tabular-nums">
              <span className="rounded-[2px] border border-[#1E261E] bg-[#101410] px-2 py-0.5 text-[#7A8A7A]">
                {burstTargetModel}
              </span>
              <span className="rounded-[2px] border border-[#76B900]/55 bg-[#76B900]/15 px-2 py-0.5 text-[#9EFF00]">
                200 OK: {burstOk}/{burstResults.length}
              </span>
              <span className="rounded-[2px] border border-[#FFB800]/50 bg-[#FFB800]/10 px-2 py-0.5 text-[#FFB800]">
                429s: {burst429}
              </span>
              <span className="rounded-[2px] border border-[#00E5FF]/50 bg-[#00E5FF]/10 px-2 py-0.5 text-[#00E5FF]">
                Fallbacks: {burstFallback}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Body */}
      {open && (
        <div className="max-h-[340px] overflow-auto bg-[#070907]">
          {/* TAB 1: RUN HISTORY */}
          {activeTab === 'history' &&
            (runs.length === 0 ? (
              <div className="p-6 text-center font-mono text-xs text-[#6B7A6B]">
                No completed runs recorded yet. Every Arena run automatically logs telemetry here for one-click Markdown / JSON export.
              </div>
            ) : (
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="sticky top-0 z-10 border-b border-[#1E261E] bg-[#0E130E] text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                  <tr>
                    <th className="px-3 py-2">Time</th>
                    <th className="px-3 py-2">Panel</th>
                    <th className="px-3 py-2">Model</th>
                    <th className="px-3 py-2 text-center">Think</th>
                    <th className="px-3 py-2 text-right">Max Tok</th>
                    <th className="px-3 py-2 text-right">TTFT</th>
                    <th className="px-3 py-2 text-right">First Ans</th>
                    <th className="px-3 py-2 text-right">Total</th>
                    <th className="px-3 py-2 text-right">tok/s</th>
                    <th className="px-3 py-2 text-center">Finish</th>
                    <th className="px-3 py-2 text-center">JSON</th>
                    <th className="px-3 py-2">Route</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#151B15]">
                  {runs.map((r) => (
                    <tr key={r.id} className="transition-colors hover:bg-[#161B16]/75">
                      <td className="px-3 py-1.5 text-[#7A8A7A]">{r.timestamp}</td>
                      <td className="px-3 py-1.5 font-semibold text-white">{r.panel}</td>
                      <td className="max-w-[240px] truncate px-3 py-1.5 text-zinc-200" title={r.model}>
                        {r.model}
                      </td>
                      <td className="px-3 py-1.5 text-center">
                        <span
                          className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] ${
                            r.enableThinking
                              ? 'border-[#76B900]/50 bg-[#76B900]/12 text-[#9EFF00]'
                              : 'border-[#1E261E] bg-[#101410] text-[#7A8A7A]'
                          }`}
                        >
                          {r.enableThinking ? 'ON' : 'OFF'}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-right text-[#8E9E8E]">{r.maxTokens}</td>
                      <td className="px-3 py-1.5 text-right text-[#9EFF00]">
                        {r.ttftMs !== null ? `${Math.round(r.ttftMs)}ms` : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right text-zinc-300">
                        {r.firstAnswerMs !== null ? `${Math.round(r.firstAnswerMs)}ms` : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right text-white">
                        {r.totalTimeS > 0 ? `${r.totalTimeS.toFixed(2)}s` : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right text-[#9EFF00]">
                        {r.tokensPerSec > 0 ? r.tokensPerSec.toFixed(1) : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-center">
                        {r.truncated ? (
                          <span className="text-[#FFB800]">length</span>
                        ) : r.finishReason ? (
                          <span className="text-zinc-300">{r.finishReason}</span>
                        ) : r.errorCode ? (
                          <span className="text-[#FF3B3B]">{r.errorCode}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-center">
                        {r.jsonStatus === 'PASS' ? (
                          <span className="font-semibold text-[#9EFF00]">PASS</span>
                        ) : r.jsonStatus === 'FAIL' ? (
                          <span className="font-semibold text-[#FF3B3B]">FAIL</span>
                        ) : (
                          <span className="text-[#4B584B]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        {r.fallbackTriggered ? (
                          <span className="inline-flex items-center gap-1 text-[#00E5FF]">
                            <GitBranch className="h-3 w-3" />
                            429→{r.providerName}
                          </span>
                        ) : r.rateLimited ? (
                          <span className="text-[#FFB800]">429 Blocked</span>
                        ) : (
                          <span className="text-[#8E9E8E]">{r.providerName}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}

          {/* TAB 2: SESSION METRICS */}
          {activeTab === 'metrics' && (
            <div className="space-y-3 p-3">
              {!metrics ? (
                <div className="p-4 text-center font-mono text-xs text-[#7A8A7A]">
                  Loading backend session metrics from `/api/metrics/summary`...
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 font-mono tabular-nums sm:grid-cols-4 lg:grid-cols-7">
                    <div className="hud-elevated rounded-[3px] p-2.5">
                      <div className="text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                        Total Runs
                      </div>
                      <div className="mt-0.5 text-base font-bold text-white">
                        {metrics.total_runs}
                      </div>
                    </div>
                    <div className="hud-elevated rounded-[3px] p-2.5">
                      <div className="text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                        P50 TTFT
                      </div>
                      <div className="mt-0.5 text-base font-bold text-[#9EFF00]">
                        {metrics.p50_ttft_ms !== null ? `${Math.round(metrics.p50_ttft_ms)}ms` : '—'}
                      </div>
                    </div>
                    <div className="hud-elevated rounded-[3px] p-2.5">
                      <div className="text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                        P95 TTFT
                      </div>
                      <div className="mt-0.5 text-base font-bold text-zinc-200">
                        {metrics.p95_ttft_ms !== null ? `${Math.round(metrics.p95_ttft_ms)}ms` : '—'}
                      </div>
                    </div>
                    <div className="hud-elevated rounded-[3px] p-2.5">
                      <div className="text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                        Mean tok/s
                      </div>
                      <div className="mt-0.5 text-base font-bold text-[#9EFF00]">
                        {metrics.mean_tokens_per_sec !== null
                          ? metrics.mean_tokens_per_sec.toFixed(1)
                          : '—'}
                      </div>
                    </div>
                    <div className="hud-elevated rounded-[3px] p-2.5">
                      <div className="text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                        429 Hits
                      </div>
                      <div className="mt-0.5 text-base font-bold text-[#FFB800]">
                        {metrics.rate_limited_429_count}
                      </div>
                    </div>
                    <div className="hud-elevated rounded-[3px] p-2.5">
                      <div className="text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                        Fallbacks
                      </div>
                      <div className="mt-0.5 text-base font-bold text-[#00E5FF]">
                        {metrics.fallback_count}
                      </div>
                    </div>
                    <div className="hud-elevated rounded-[3px] p-2.5">
                      <div className="text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                        Truncations
                      </div>
                      <div className="mt-0.5 text-base font-bold text-[#FFB800]">
                        {metrics.truncation_count}
                      </div>
                    </div>
                  </div>

                  {metrics.per_model.length > 0 && (
                    <div className="overflow-x-auto rounded-[3px] border border-[#1E261E]">
                      <table className="w-full text-left font-mono text-xs tabular-nums">
                        <thead className="sticky top-0 border-b border-[#1E261E] bg-[#0E130E] text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                          <tr>
                            <th className="px-3 py-2">Model</th>
                            <th className="px-3 py-2 text-right">Runs (OK)</th>
                            <th className="px-3 py-2 text-right">P50 TTFT</th>
                            <th className="px-3 py-2 text-right">P95 TTFT</th>
                            <th className="px-3 py-2 text-right">Mean tok/s</th>
                            <th className="px-3 py-2 text-right">429s</th>
                            <th className="px-3 py-2 text-right">Fallbacks</th>
                            <th className="px-3 py-2 text-right">Truncated</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#151B15]">
                          {metrics.per_model.map((m) => (
                            <tr key={m.model} className="transition-colors hover:bg-[#161B16]/75">
                              <td className="px-3 py-1.5 text-zinc-200">{m.model}</td>
                              <td className="px-3 py-1.5 text-right text-zinc-300">
                                {m.runs} ({m.ok_runs})
                              </td>
                              <td className="px-3 py-1.5 text-right text-[#9EFF00]">
                                {m.p50_ttft_ms !== null ? `${Math.round(m.p50_ttft_ms)}ms` : '—'}
                              </td>
                              <td className="px-3 py-1.5 text-right text-zinc-300">
                                {m.p95_ttft_ms !== null ? `${Math.round(m.p95_ttft_ms)}ms` : '—'}
                              </td>
                              <td className="px-3 py-1.5 text-right text-[#9EFF00]">
                                {m.mean_tokens_per_sec !== null
                                  ? m.mean_tokens_per_sec.toFixed(1)
                                  : '—'}
                              </td>
                              <td className="px-3 py-1.5 text-right text-[#FFB800]">
                                {m.rate_limited_429_count}
                              </td>
                              <td className="px-3 py-1.5 text-right text-[#00E5FF]">
                                {m.fallback_count}
                              </td>
                              <td className="px-3 py-1.5 text-right text-[#FFB800]">
                                {m.truncation_count}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 3: BURST TELEMETRY */}
          {activeTab === 'burst' &&
            (burstResults.length === 0 ? (
              <div className="p-6 text-center font-mono text-xs text-[#6B7A6B]">
                Click <span className="text-[#9EFF00]">Burst Test (5 rapid calls)</span> to stress-test HTTP 429 rate-limit handling and automatic fallback routing.
              </div>
            ) : (
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="sticky top-0 z-10 border-b border-[#1E261E] bg-[#0E130E] text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                  <tr>
                    <th className="px-3 py-2">Call</th>
                    <th className="px-3 py-2">Req ID</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Routed To</th>
                    <th className="px-3 py-2 text-right">TTFT</th>
                    <th className="px-3 py-2 text-right">Total</th>
                    <th className="px-3 py-2 text-right">tok/s</th>
                    <th className="px-3 py-2">Finish</th>
                    <th className="px-3 py-2">Trace / Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#151B15]">
                  {burstResults.map((r) => (
                    <tr key={r.index} className="transition-colors hover:bg-[#161B16]/75">
                      <td className="px-3 py-1.5 text-[#7A8A7A]">#{r.index}</td>
                      <td className="px-3 py-1.5 text-[10px] text-[#6E7D6E]">
                        {r.requestId ?? '—'}
                      </td>
                      <td className="px-3 py-1.5">
                        {r.status === 'running' ? (
                          <span className="inline-flex items-center gap-1 text-[#9EFF00]">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Live
                          </span>
                        ) : r.httpStatus === 200 ? (
                          <span className={r.fallbackTriggered ? 'text-[#00E5FF]' : 'text-[#9EFF00]'}>
                            200 OK
                          </span>
                        ) : r.rateLimited ? (
                          <span className="text-[#FFB800]">429</span>
                        ) : (
                          <span className="text-[#FF3B3B]">
                            {r.httpStatus ? `HTTP ${r.httpStatus}` : 'ERR'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <span className="text-zinc-200">{r.providerName}</span>{' '}
                        <span className="text-[10px] text-[#7A8A7A]">{r.model}</span>
                      </td>
                      <td className="px-3 py-1.5 text-right text-[#9EFF00]">
                        {r.ttftMs !== null ? `${Math.round(r.ttftMs)}ms` : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right text-white">
                        {r.totalTimeS !== null ? `${r.totalTimeS.toFixed(2)}s` : '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right text-[#9EFF00]">
                        {r.tokensPerSec !== null && r.tokensPerSec > 0
                          ? r.tokensPerSec.toFixed(1)
                          : '—'}
                      </td>
                      <td className="px-3 py-1.5">
                        {r.truncated ? (
                          <span className="text-[#FFB800]">length</span>
                        ) : (
                          <span className="text-[#8E9E8E]">
                            {r.finishReason ?? r.errorCode ?? '—'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-1.5">
                          {r.fallbackTriggered && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-1.5 py-0.5 text-[10px] text-[#00E5FF]">
                              <GitBranch className="h-2.5 w-2.5" />
                              Fallback
                            </span>
                          )}
                          <span className="max-w-[240px] truncate text-[11px] text-[#8E9E8E]">
                            {r.note}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
        </div>
      )}
    </section>
  );
}
