import { ArrowLeftRight, Gauge, Zap } from 'lucide-react';
import type { PanelState } from '../types';

interface DeltaBannerProps {
  panelA: PanelState;
  panelB: PanelState;
}

export function DeltaBanner({ panelA, panelB }: DeltaBannerProps) {
  if (panelA.status !== 'done' || panelB.status !== 'done') {
    return null;
  }

  const ttftA = panelA.ttftMs;
  const ttftB = panelB.ttftMs;
  let ttftSummary: string | null = null;
  let ttftWinner: 'A' | 'B' | null = null;

  if (ttftA !== null && ttftB !== null && ttftA > 0 && ttftB > 0) {
    if (ttftA <= ttftB) {
      const ratio = ttftB / ttftA;
      ttftWinner = 'A';
      ttftSummary = `Panel A: ${ratio.toFixed(2)}x faster TTFT (-${Math.round(ttftB - ttftA)}ms)`;
    } else {
      const ratio = ttftA / ttftB;
      ttftWinner = 'B';
      ttftSummary = `Panel B: ${ratio.toFixed(2)}x faster TTFT (-${Math.round(ttftA - ttftB)}ms)`;
    }
  }

  const tpsA = panelA.tokensPerSec;
  const tpsB = panelB.tokensPerSec;
  let tpsSummary: string | null = null;
  if (tpsA > 0 && tpsB > 0) {
    const diff = Math.abs(tpsA - tpsB);
    const leader = tpsA >= tpsB ? 'Panel A' : 'Panel B';
    tpsSummary = `${leader}: +${diff.toFixed(1)} tok/s`;
  }

  let totalSummary: string | null = null;
  if (panelA.totalTimeS > 0 && panelB.totalTimeS > 0) {
    if (panelA.totalTimeS <= panelB.totalTimeS) {
      totalSummary = `Panel A: ${(panelB.totalTimeS / panelA.totalTimeS).toFixed(2)}x faster total`;
    } else {
      totalSummary = `Panel B: ${(panelA.totalTimeS / panelB.totalTimeS).toFixed(2)}x faster total`;
    }
  }

  const winnerIsSecondary = ttftWinner === 'B' && panelB.fallbackTriggered;

  return (
    <div className="hud-surface flex flex-wrap items-center justify-center gap-2 rounded-[3px] border-[#76B900]/45 px-3 py-1.5 font-mono text-[11px] tabular-nums shadow-[0_0_12px_rgba(118,185,0,0.14)]">
      <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
        <ArrowLeftRight className="h-3 w-3 text-[#76B900]" />
        Arena Delta
      </span>

      {ttftSummary && (
        <span
          className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 font-semibold ${
            winnerIsSecondary
              ? 'border-[#00E5FF]/55 bg-[#00E5FF]/10 text-[#00E5FF]'
              : 'border-[#76B900]/65 bg-[#76B900]/15 text-[#9EFF00]'
          }`}
        >
          <Zap className="h-3 w-3" />
          {ttftSummary}
        </span>
      )}

      {tpsSummary && (
        <span className="inline-flex items-center gap-1 rounded-[2px] border border-[#1E261E] bg-[#101410] px-2 py-0.5 text-zinc-100">
          <Gauge className="h-3 w-3 text-[#76B900]" />
          {tpsSummary}
        </span>
      )}

      {totalSummary && (
        <span className="rounded-[2px] border border-[#1E261E] bg-[#101410] px-2 py-0.5 text-[#9FB09F]">
          {totalSummary}
        </span>
      )}
    </div>
  );
}
