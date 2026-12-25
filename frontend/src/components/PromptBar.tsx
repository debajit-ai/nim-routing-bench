import {
  Brain,
  CheckCircle2,
  Flame,
  Play,
  SlidersHorizontal,
  Square,
  TerminalSquare,
} from 'lucide-react';
import { PRESET_PROMPTS } from '../data/presets';
import type { PresetPrompt } from '../types';

interface PromptBarProps {
  activePresetId: string | null;
  onSelectPreset: (preset: PresetPrompt) => void;
  hasSystemPrompt: boolean;
  onOpenSystemDrawer: () => void;
  userPrompt: string;
  onUserPromptChange: (value: string) => void;
  temperature: number;
  onTemperatureChange: (value: number) => void;
  maxTokens: number;
  onMaxTokensChange: (value: number) => void;
  enableThinking: boolean;
  onEnableThinkingChange: (value: boolean) => void;
  validateJson: boolean;
  onValidateJsonChange: (value: boolean) => void;
  isRunning: boolean;
  isBurstRunning: boolean;
  canRun: boolean;
  onRunArena: () => void;
  onStopArena: () => void;
  onRunBurst: () => void;
  onStopBurst: () => void;
}

const COMPACT_PRESET_LABELS: Record<string, string> = {
  'json-tool-call': 'JSON Tool-Call',
  'agent-plan': 'Agent Execution Plan',
  'code-refactor': 'TS/Py Code Refactor',
};

export function PromptBar({
  activePresetId,
  onSelectPreset,
  hasSystemPrompt,
  onOpenSystemDrawer,
  userPrompt,
  onUserPromptChange,
  temperature,
  onTemperatureChange,
  maxTokens,
  onMaxTokensChange,
  enableThinking,
  onEnableThinkingChange,
  validateJson,
  onValidateJsonChange,
  isRunning,
  isBurstRunning,
  canRun,
  onRunArena,
  onStopArena,
  onRunBurst,
  onStopBurst,
}: PromptBarProps) {
  return (
    <section className="hud-surface rounded-[4px] p-3">
      {/* Row 1: Single-line Non-Wrapping Control Deck */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 xl:flex-nowrap">
        {/* Left: Presets */}
        <div className="flex flex-wrap items-center gap-1.5 xl:flex-nowrap">
          <span className="mr-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
            Presets
          </span>
          {PRESET_PROMPTS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                title={`${preset.title} — ${preset.description}`}
                onClick={() => onSelectPreset(preset)}
                className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border px-2.5 font-mono text-[11px] transition ${
                  active
                    ? 'border-[#76B900] bg-[#76B900]/15 text-white shadow-[0_0_10px_rgba(118,185,0,0.2)]'
                    : 'border-[#1E261E] bg-[#101410] text-[#98A898] hover:border-[#2F3D2F] hover:text-white'
                }`}
              >
                <span>{COMPACT_PRESET_LABELS[preset.id] ?? preset.title}</span>
                {preset.validateJson && (
                  <span className="rounded-[2px] border border-[#76B900]/40 bg-[#76B900]/15 px-1 py-0.5 text-[9px] font-semibold text-[#9EFF00]">
                    JSON
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Right: Parameters (Monochrome Titanium + NVIDIA Green) */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[#98A898] xl:flex-nowrap">
          <label className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[3px] border border-[#1E261E] bg-[#101410] px-2">
            <SlidersHorizontal className="h-3 w-3 text-[#7A8A7A]" />
            <span className="text-[10px] uppercase tracking-[0.12em] text-[#7A8A7A]">Temp</span>
            <input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={temperature}
              onChange={(e) => onTemperatureChange(Number(e.target.value))}
              className="w-9 bg-transparent text-center font-mono text-[11px] tabular-nums text-white focus:outline-none"
            />
          </label>

          <label className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[3px] border border-[#1E261E] bg-[#101410] px-2">
            <span className="text-[10px] uppercase tracking-[0.12em] text-[#7A8A7A] whitespace-nowrap">
              Max Tok
            </span>
            <input
              type="number"
              min={64}
              max={16384}
              step={64}
              value={maxTokens}
              onChange={(e) => onMaxTokensChange(Number(e.target.value))}
              className="w-13 bg-transparent text-center font-mono text-[11px] tabular-nums text-white focus:outline-none"
            />
          </label>

          <button
            type="button"
            aria-pressed={enableThinking}
            onClick={() => onEnableThinkingChange(!enableThinking)}
            title="Toggle thinking / reasoning tokens (sends chat_template_kwargs.enable_thinking=false to NIM when OFF)"
            className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border px-2.5 font-mono text-[11px] font-medium transition ${
              enableThinking
                ? 'border-[#76B900]/75 bg-[#76B900]/12 text-[#9EFF00]'
                : 'border-[#1E261E] bg-[#101410] text-[#7A8A7A] hover:border-[#2F3D2F] hover:text-zinc-200'
            }`}
          >
            <Brain className="h-3 w-3" />
            <span>Thinking: {enableThinking ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            aria-pressed={validateJson}
            onClick={() => onValidateJsonChange(!validateJson)}
            title="Auto-validate strict JSON parsing on completion"
            className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[3px] border px-2 font-mono text-[11px] transition ${
              validateJson
                ? 'border-[#76B900]/65 bg-[#76B900]/12 text-[#9EFF00]'
                : 'border-[#1E261E] bg-[#101410] text-[#7A8A7A] hover:border-[#2F3D2F] hover:text-zinc-200'
            }`}
          >
            <CheckCircle2 className="h-3 w-3" />
            <span>JSON Check</span>
          </button>

          <button
            type="button"
            onClick={onOpenSystemDrawer}
            title="Edit System Prompt in slide-over drawer"
            className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[#1E261E] bg-[#101410] px-2 font-mono text-[11px] text-zinc-200 transition hover:border-[#76B900]/60 hover:bg-[#161B16] hover:text-white"
          >
            <TerminalSquare className="h-3 w-3 text-[#76B900]" />
            <span>System</span>
            {hasSystemPrompt && <span className="h-1.5 w-1.5 rounded-full bg-[#9EFF00]" />}
          </button>
        </div>
      </div>

      {/* Row 2: Prompt Input + Action Stack */}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-stretch">
        <textarea
          value={userPrompt}
          onChange={(e) => onUserPromptChange(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canRun && !isRunning) {
              e.preventDefault();
              onRunArena();
            }
          }}
          rows={3}
          placeholder="Enter benchmark prompt or pick a preset above... (Ctrl+Enter to dispatch Panel A + B)"
          className="min-h-[84px] flex-1 resize-y rounded-[3px] border border-[#1E261E] bg-[#050705] px-3 py-2 font-mono text-xs leading-relaxed text-white placeholder:text-[#556355] focus:border-[#76B900] focus:outline-none"
        />

        <div className="flex shrink-0 flex-row gap-2 md:w-[232px] md:flex-col">
          {isRunning ? (
            <button
              type="button"
              onClick={onStopArena}
              className="flex h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-[3px] border border-[#FF3B3B]/70 bg-[#FF3B3B]/15 px-3 font-mono text-xs font-bold uppercase tracking-wider text-[#FF3B3B] transition hover:bg-[#FF3B3B]/25"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Abort Streams
            </button>
          ) : (
            <button
              type="button"
              onClick={onRunArena}
              disabled={!canRun}
              className="flex h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-[3px] bg-[#76B900] px-3 font-sans text-xs font-bold uppercase tracking-wider text-black shadow-[0_0_12px_rgba(118,185,0,0.35)] transition hover:bg-[#8CD400] hover:shadow-[0_0_18px_rgba(158,255,0,0.45)] disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              RUN SIDE-BY-SIDE
            </button>
          )}

          {isBurstRunning ? (
            <button
              type="button"
              onClick={onStopBurst}
              className="flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[#FFB800]/65 bg-[#FFB800]/15 px-3 font-mono text-[11px] font-semibold text-[#FFB800] transition hover:bg-[#FFB800]/25"
            >
              <Square className="h-3 w-3 fill-current" />
              Abort Burst (5x)
            </button>
          ) : (
            <button
              type="button"
              onClick={onRunBurst}
              disabled={!canRun}
              title="Fire 5 concurrent calls to Panel A's NIM model to exercise HTTP 429 rate-limit handling & automatic fallback"
              className="flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[#1E261E] bg-[#101410] px-3 font-mono text-[11px] font-medium text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition hover:border-[#76B900]/60 hover:bg-[#161B16] hover:text-[#9EFF00] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Flame className="h-3.5 w-3.5 text-[#76B900]" />
              Burst Test (5 rapid calls)
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
