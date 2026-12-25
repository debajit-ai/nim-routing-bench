import { useId } from 'react';
import type { ThroughputPoint } from '../types';

interface TelemetryVisualsProps {
  status: 'idle' | 'streaming' | 'done' | 'error';
  ttftMs: number | null;
  reasoningMs: number;
  generationMs: number;
  totalMs: number;
  elapsedLiveS: number;
  reasoningTokens: number;
  answerTokens: number;
  totalTokens: number;
  tpsHistory: ThroughputPoint[];
  currentTps: number;
}

function fmtMs(ms: number): string {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(2)}s`;
  }
  return `${Math.round(ms)}ms`;
}

export function TelemetryVisuals({
  status,
  ttftMs,
  reasoningMs,
  generationMs,
  totalMs,
  elapsedLiveS,
  reasoningTokens,
  answerTokens,
  totalTokens,
  tpsHistory,
  currentTps,
}: TelemetryVisualsProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `spark-grad-${uid}`;
  const glowId = `spark-glow-${uid}`;

  const liveTotalMs = status === 'streaming' ? Math.max(1, elapsedLiveS * 1000) : totalMs;
  const waitMs = ttftMs ?? (status === 'streaming' ? liveTotalMs : 0);

  const effectiveReasonMs =
    status === 'done'
      ? reasoningMs
      : reasoningTokens > 0 && answerTokens === 0 && ttftMs !== null
        ? Math.max(0, liveTotalMs - ttftMs)
        : reasoningMs;

  const effectiveGenMs =
    status === 'done'
      ? generationMs
      : answerTokens > 0 && ttftMs !== null
        ? Math.max(0, liveTotalMs - ttftMs - effectiveReasonMs)
        : 0;

  const sumPhaseMs = Math.max(1, waitMs + effectiveReasonMs + effectiveGenMs);
  const waitPct = status === 'idle' ? 0 : (waitMs / sumPhaseMs) * 100;
  const reasonPct = status === 'idle' ? 0 : (effectiveReasonMs / sumPhaseMs) * 100;
  const genPct = status === 'idle' ? 0 : Math.max(0, 100 - waitPct - reasonPct);

  const tokenTotal = Math.max(totalTokens, reasoningTokens + answerTokens);
  const reasonTokPct = tokenTotal > 0 ? (reasoningTokens / tokenTotal) * 100 : 0;
  const answerTokPct = tokenTotal > 0 ? 100 - reasonTokPct : 0;

  // Sparkline SVG geometry (oscilloscope grid even when idle)
  const W = 220;
  const H = 40;
  const padY = 4;
  const points =
    tpsHistory.length >= 2
      ? tpsHistory
      : currentTps > 0
        ? [
            { elapsedMs: 0, tps: currentTps },
            { elapsedMs: 1, tps: currentTps },
          ]
        : [];
  const maxTps = points.length > 0 ? Math.max(10, ...points.map((p) => p.tps)) : 100;
  const peakTps = points.length > 0 ? Math.max(...points.map((p) => p.tps)) : 0;

  const coords = points.map((pt, i) => {
    const x = points.length === 1 ? W : (i / (points.length - 1)) * W;
    const normY = Math.min(1, Math.max(0, pt.tps / maxTps));
    const y = H - padY - normY * (H - padY * 2);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ');
  const areaPath =
    coords.length >= 2
      ? `${linePath} L${coords[coords.length - 1].x},${H} L${coords[0].x},${H} Z`
      : '';

  return (
    <div className="grid grid-cols-1 gap-px border-b border-[#1E261E] bg-[#1E261E] md:grid-cols-12">
      {/* Phase Latency & Token Split */}
      <div className="flex flex-col justify-between gap-2 bg-[#080B08] px-3 py-2 md:col-span-7">
        {/* Phase Breakdown Bar */}
        <div>
          <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[10px]">
            <span className="uppercase tracking-[0.14em] text-[#7A8A7A]">Phase Latency</span>
            <span className="tabular-nums text-[#7A8A7A]">
              {status === 'idle' ? (
                '0ms · 0ms · 0ms'
              ) : (
                <>
                  <span className="text-[#9EFF00]">Wait {fmtMs(waitMs)}</span>
                  <span className="mx-1 text-[#2E382E]">|</span>
                  <span className="text-[#94A3B8]">Reason {fmtMs(effectiveReasonMs)}</span>
                  <span className="mx-1 text-[#2E382E]">|</span>
                  <span className="text-[#76B900]">Answer {fmtMs(effectiveGenMs)}</span>
                </>
              )}
            </span>
          </div>
          <svg
            viewBox="0 0 300 8"
            preserveAspectRatio="none"
            className="h-2 w-full overflow-hidden rounded-[2px] border border-[#1A211A] bg-[#050705]"
            aria-label="Latency phase breakdown"
          >
            {waitPct > 0 && (
              <rect x="0" y="0" width={(waitPct * 3).toFixed(1)} height="8" fill="#9EFF00">
                <title>Wait / TTFT: {fmtMs(waitMs)}</title>
              </rect>
            )}
            {reasonPct > 0 && (
              <rect
                x={(waitPct * 3).toFixed(1)}
                y="0"
                width={(reasonPct * 3).toFixed(1)}
                height="8"
                fill="#64748B"
              >
                <title>Reasoning: {fmtMs(effectiveReasonMs)}</title>
              </rect>
            )}
            {genPct > 0 && (
              <rect
                x={((waitPct + reasonPct) * 3).toFixed(1)}
                y="0"
                width={(genPct * 3).toFixed(1)}
                height="8"
                fill="#76B900"
              >
                <title>Answer Generation: {fmtMs(effectiveGenMs)}</title>
              </rect>
            )}
          </svg>
        </div>

        {/* Token Split Ratio Bar */}
        <div>
          <div className="mb-1 flex items-center justify-between gap-2 font-mono text-[10px]">
            <span className="uppercase tracking-[0.14em] text-[#7A8A7A]">Token Split</span>
            <span className="tabular-nums text-[#7A8A7A]">
              {tokenTotal > 0 ? (
                <>
                  <span className="text-[#94A3B8]">Reason {reasoningTokens}</span>
                  <span className="mx-1 text-[#2E382E]">|</span>
                  <span className="text-[#76B900]">Answer {answerTokens}</span>
                  <span className="mx-1 text-[#2E382E]">|</span>
                  <span className="text-zinc-200">{tokenTotal} tok</span>
                </>
              ) : (
                '0 R · 0 A'
              )}
            </span>
          </div>
          <svg
            viewBox="0 0 300 6"
            preserveAspectRatio="none"
            className="h-1.5 w-full overflow-hidden rounded-[2px] border border-[#1A211A] bg-[#050705]"
            aria-label="Reasoning versus answer token ratio"
          >
            {reasonTokPct > 0 && (
              <rect x="0" y="0" width={(reasonTokPct * 3).toFixed(1)} height="6" fill="#64748B">
                <title>Reasoning Tokens: {reasoningTokens}</title>
              </rect>
            )}
            {answerTokPct > 0 && (
              <rect
                x={(reasonTokPct * 3).toFixed(1)}
                y="0"
                width={(answerTokPct * 3).toFixed(1)}
                height="6"
                fill="#76B900"
              >
                <title>Answer Tokens: {answerTokens}</title>
              </rect>
            )}
          </svg>
        </div>
      </div>

      {/* Oscilloscope Throughput Sparkline */}
      <div className="flex flex-col justify-between bg-[#080B08] px-3 py-2 md:col-span-5">
        <div className="mb-1 flex items-center justify-between font-mono text-[10px]">
          <span className="uppercase tracking-[0.14em] text-[#7A8A7A]">Throughput</span>
          <span className="tabular-nums text-[#7A8A7A]">
            {peakTps > 0 ? (
              <>
                Peak <span className="font-semibold text-[#9EFF00]">{peakTps.toFixed(1)}</span>{' '}
                <span className="text-[#5E6D5E]">tok/s</span>
              </>
            ) : (
              'AWAITING SIGNAL'
            )}
          </span>
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="h-10 w-full rounded-[2px] border border-[#1A211A] bg-[#040604]"
          aria-label="Live throughput oscilloscope sparkline"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(118, 185, 0, 0.22)" />
              <stop offset="100%" stopColor="rgba(118, 185, 0, 0)" />
            </linearGradient>
            <filter id={glowId} x="-10%" y="-30%" width="120%" height="160%">
              <feGaussianBlur stdDeviation="1.4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Dashed Horizontal Reference Gridlines */}
          <line
            x1="0"
            y1={H * 0.25}
            x2={W}
            y2={H * 0.25}
            stroke="#1E261E"
            strokeWidth="0.75"
            strokeDasharray="3 3"
          />
          <line
            x1="0"
            y1={H * 0.5}
            x2={W}
            y2={H * 0.5}
            stroke="#1E261E"
            strokeWidth="0.75"
            strokeDasharray="3 3"
          />
          <line
            x1="0"
            y1={H * 0.75}
            x2={W}
            y2={H * 0.75}
            stroke="#1E261E"
            strokeWidth="0.75"
            strokeDasharray="3 3"
          />

          {/* Idle baseline pulse track */}
          {coords.length === 0 && (
            <line
              x1="0"
              y1={H - 5}
              x2={W}
              y2={H - 5}
              stroke="#1F2B1F"
              strokeWidth="1"
            />
          )}

          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="#9EFF00"
              strokeWidth="1.6"
              strokeLinejoin="round"
              strokeLinecap="round"
              filter={`url(#${glowId})`}
            />
          )}
          {coords.length > 0 && (
            <circle
              cx={coords[coords.length - 1].x}
              cy={coords[coords.length - 1].y}
              r="2.4"
              fill="#9EFF00"
            />
          )}
        </svg>
      </div>
    </div>
  );
}
