import type { LedgerRunEntry } from '../types';

export function formatLedgerMarkdown(runs: LedgerRunEntry[]): string {
  const header = [
    '| Time | Panel | Model | Thinking | Max Tok | TTFT (ms) | First Ans (ms) | Total (s) | tok/s | Finish | JSON | Route |',
    '| --- | :---: | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | --- |',
  ];

  const rows = runs.map((r) => {
    const ttft = r.ttftMs !== null ? r.ttftMs.toFixed(0) : '—';
    const firstAns = r.firstAnswerMs !== null ? r.firstAnswerMs.toFixed(0) : '—';
    const total = r.totalTimeS > 0 ? r.totalTimeS.toFixed(2) : '—';
    const tps = r.tokensPerSec > 0 ? r.tokensPerSec.toFixed(1) : '—';
    const finish = r.finishReason
      ? r.truncated
        ? `${r.finishReason} (TRUNC)`
        : r.finishReason
      : r.errorCode ?? '—';
    const route = r.fallbackTriggered
      ? `429→${r.providerName}`
      : r.rateLimited
        ? '429 Blocked'
        : r.providerName;
    return `| ${r.timestamp} | ${r.panel} | \`${r.model}\` | ${r.enableThinking ? 'ON' : 'OFF'} | ${r.maxTokens} | ${ttft} | ${firstAns} | ${total} | ${tps} | ${finish} | ${r.jsonStatus} | ${route} |`;
  });

  return [...header, ...rows].join('\n');
}

export function downloadLedgerJson(runs: LedgerRunEntry[]): void {
  const payload = {
    tool: 'NIM Routing Bench',
    exported_at: new Date().toISOString(),
    run_count: runs.length,
    runs,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  link.href = url;
  link.download = `nim-routing-bench-${stamp}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
