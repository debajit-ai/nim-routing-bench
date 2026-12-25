import { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Layers,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { SECONDARY_TEMPLATES } from '../data/presets';
import type { SecondaryProviderConfig } from '../types';

interface ConfigBarProps {
  nimApiKey: string;
  onNimApiKeyChange: (key: string) => void;
  onTestConnection: () => void;
  connectionStatus: 'idle' | 'testing' | 'connected' | 'error';
  modelCount: number;
  connectionError: string | null;
  secondaryConfig: SecondaryProviderConfig;
  onSecondaryConfigChange: (config: SecondaryProviderConfig) => void;
  secondaryApiKey: string;
  onSecondaryApiKeyChange: (key: string) => void;
  autoFallbackOn429: boolean;
  onAutoFallbackChange: (enabled: boolean) => void;
  hasSystemPrompt: boolean;
  onOpenDrawer: (tab: 'system' | 'catalog') => void;
}

/** Original geometric silicon-die & routing-pulse emblem (no trademarked logos). */
function RoutingDieEmblem() {
  return (
    <svg
      width="30"
      height="30"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <polygon
        points="6,2 26,2 30,6 30,26 26,30 6,30 2,26 2,6"
        fill="#0A0D0A"
        stroke="#76B900"
        strokeWidth="1.5"
      />
      <rect
        x="8"
        y="8"
        width="16"
        height="16"
        rx="1.5"
        fill="#101410"
        stroke="#2B382B"
        strokeWidth="1"
      />
      <path
        d="M5 12H8M5 20H8M24 12H27M24 20H27M12 5V8M20 5V8M12 24V27M20 24V27"
        stroke="#76B900"
        strokeWidth="1.25"
        strokeLinecap="square"
      />
      <path
        d="M10.5 16H13.5L15.2 12L17.2 20L19 16H21.5"
        stroke="#9EFF00"
        strokeWidth="1.6"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

export function ConfigBar({
  nimApiKey,
  onNimApiKeyChange,
  onTestConnection,
  connectionStatus,
  modelCount,
  connectionError,
  secondaryConfig,
  onSecondaryConfigChange,
  secondaryApiKey,
  onSecondaryApiKeyChange,
  autoFallbackOn429,
  onAutoFallbackChange,
  hasSystemPrompt,
  onOpenDrawer,
}: ConfigBarProps) {
  const [showNimKey, setShowNimKey] = useState(false);
  const [showSecondaryKey, setShowSecondaryKey] = useState(false);
  const [secondaryOpen, setSecondaryOpen] = useState(false);

  const secondaryReady =
    Boolean(secondaryConfig.base_url.trim()) &&
    Boolean(secondaryConfig.model.trim()) &&
    Boolean(secondaryApiKey.trim());

  const applyTemplate = (templateId: string) => {
    const tpl = SECONDARY_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    onSecondaryConfigChange({
      name: tpl.name,
      base_url: tpl.base_url,
      model: tpl.defaultModel,
    });
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[#1E261E] bg-[#030403]/95 backdrop-blur-md">
      <div className="mx-auto max-w-[1640px] px-4 sm:px-6">
        <div className="flex min-h-[54px] flex-wrap items-center justify-between gap-2.5 py-2 xl:flex-nowrap">
          {/* Left: Original Silicon Die Emblem + Title */}
          <div className="flex shrink-0 items-center gap-2.5">
            <RoutingDieEmblem />
            <div className="flex items-center gap-2.5">
              <div className="flex flex-col">
                <span className="font-sans text-[13px] font-bold tracking-[0.12em] text-white uppercase whitespace-nowrap leading-tight">
                  NIM ROUTING BENCH
                </span>
                <span className="font-mono text-[9px] tracking-[0.14em] text-[#7A8A7A] uppercase whitespace-nowrap">
                  INFERENCE TELEMETRY HUD
                </span>
              </div>
              <span className="hidden rounded-[2px] border border-[#1E261E] bg-[#0A0D0A] px-2 py-0.5 font-mono text-[10px] text-[#7A8A7A] 2xl:inline-flex">
                integrate.api.nvidia.com/v1
              </span>
            </div>
          </div>

          {/* Right: API Key + Test + LED + Fallback + Secondary + Drawer */}
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2 xl:flex-nowrap">
            {/* Password-masked NIM Key */}
            <div className="relative flex w-full min-w-[190px] max-w-[260px] items-center">
              <KeyRound className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#7A8A7A]" />
              <input
                type={showNimKey ? 'text' : 'password'}
                value={nimApiKey}
                onChange={(e) => onNimApiKeyChange(e.target.value)}
                placeholder="nvapi-... (session only)"
                autoComplete="off"
                spellCheck={false}
                aria-label="NVIDIA NIM API Key"
                className="h-8 w-full rounded-[3px] border border-[#1E261E] bg-[#101410] pl-8 pr-8 font-mono text-xs text-white placeholder:text-[#556355] focus:border-[#76B900] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowNimKey((v) => !v)}
                className="absolute right-2 text-[#7A8A7A] transition hover:text-white"
                title={showNimKey ? 'Hide key' : 'Show key'}
              >
                {showNimKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>

            <button
              type="button"
              onClick={onTestConnection}
              disabled={connectionStatus === 'testing' || !nimApiKey.trim()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[#76B900]/70 bg-[#101410] px-2.5 font-mono text-[11px] font-medium text-[#9EFF00] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition hover:border-[#9EFF00] hover:bg-[#161B16] hover:shadow-[0_0_12px_rgba(118,185,0,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              {connectionStatus === 'testing' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-[#76B900]" />
              )}
              Test Connection
            </button>

            {/* Pulsing Live Green Status LED */}
            {connectionStatus === 'connected' && (
              <button
                type="button"
                onClick={() => onOpenDrawer('catalog')}
                title="Browse live fetched models"
                className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-[3px] border border-[#76B900]/60 bg-[#76B900]/10 px-2.5 font-mono text-[11px] text-[#9EFF00] shadow-[0_0_12px_rgba(118,185,0,0.25)] transition hover:bg-[#76B900]/20"
              >
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#9EFF00] opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#9EFF00]" />
                </span>
                <span className="tabular-nums font-semibold">LIVE · {modelCount}</span>
              </button>
            )}

            {connectionStatus === 'error' && (
              <span
                title={connectionError ?? 'Connection failed'}
                className="inline-flex h-8 max-w-[180px] shrink-0 items-center gap-1.5 truncate rounded-[3px] border border-[#FF3B3B]/50 bg-[#FF3B3B]/10 px-2.5 font-mono text-[11px] text-[#FF3B3B]"
              >
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span className="truncate">{connectionError ?? 'Auth failed'}</span>
              </span>
            )}

            <span className="hidden h-5 w-px bg-[#1E261E] xl:block" />

            {/* Inline Auto-Fallback on 429 Toggle (Ice Cyan only when active) */}
            <button
              type="button"
              role="switch"
              aria-checked={autoFallbackOn429}
              onClick={() => onAutoFallbackChange(!autoFallbackOn429)}
              title="Automatically reroute HTTP 429 from NVIDIA NIM to your secondary provider"
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border px-2.5 font-mono text-[11px] transition ${
                autoFallbackOn429
                  ? 'border-[#00E5FF]/65 bg-[#00E5FF]/10 text-[#00E5FF] shadow-[0_0_10px_rgba(0,229,255,0.2)]'
                  : 'border-[#1E261E] bg-[#101410] text-[#7A8A7A] hover:border-[#2E3A2E] hover:text-zinc-200'
              }`}
            >
              <GitBranch className="h-3 w-3" />
              <span>429 Fallback: {autoFallbackOn429 ? 'ON' : 'OFF'}</span>
            </button>

            {/* Secondary Provider Drawer Toggle */}
            <button
              type="button"
              onClick={() => setSecondaryOpen((v) => !v)}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border px-2.5 font-mono text-[11px] transition ${
                secondaryOpen || secondaryReady
                  ? 'border-[#00E5FF]/50 bg-[#101410] text-[#00E5FF]'
                  : 'border-[#1E261E] bg-[#101410] text-zinc-300 hover:border-[#2E3A2E] hover:text-white'
              }`}
            >
              <span>{secondaryReady ? secondaryConfig.name : 'Secondary'}</span>
              {secondaryReady && <span className="h-1.5 w-1.5 rounded-full bg-[#00E5FF]" />}
              {secondaryOpen ? (
                <ChevronUp className="h-3 w-3 text-[#7A8A7A]" />
              ) : (
                <ChevronDown className="h-3 w-3 text-[#7A8A7A]" />
              )}
            </button>

            {/* Catalog & Sys Drawer Trigger (Titanium + NVIDIA Green indicator) */}
            <button
              type="button"
              onClick={() => onOpenDrawer('catalog')}
              title="Open System Prompt & Live Model Catalog drawer"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[#1E261E] bg-[#101410] px-2.5 font-mono text-[11px] text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition hover:border-[#76B900]/60 hover:bg-[#161B16] hover:text-white"
            >
              <Layers className="h-3.5 w-3.5 text-[#76B900]" />
              <span>Catalog &amp; Sys</span>
              {hasSystemPrompt && <span className="h-1.5 w-1.5 rounded-full bg-[#9EFF00]" />}
            </button>
          </div>
        </div>

        {/* Collapsible Secondary Provider Panel */}
        {secondaryOpen && (
          <div className="hud-surface mb-3 rounded-[3px] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                  Secondary OpenAI-Compatible Endpoint
                </span>
                <div className="flex items-center gap-1">
                  {SECONDARY_TEMPLATES.map((tpl) => {
                    const active = secondaryConfig.name === tpl.name;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyTemplate(tpl.id)}
                        className={`rounded-[2px] border px-2 py-0.5 font-mono text-[11px] transition ${
                          active
                            ? 'border-[#00E5FF]/65 bg-[#00E5FF]/15 text-[#00E5FF]'
                            : 'border-[#1E261E] bg-[#101410] text-[#7A8A7A] hover:border-[#2E3A2E] hover:text-white'
                        }`}
                      >
                        {tpl.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {autoFallbackOn429 && !secondaryReady && (
                <span className="flex items-center gap-1 font-mono text-[11px] text-[#FFB800]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Fill Base URL, Model ID, and API Key to activate 429 fallback
                </span>
              )}
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-12">
              <div className="md:col-span-2">
                <label className="mb-1 block font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                  Provider Name
                </label>
                <input
                  type="text"
                  value={secondaryConfig.name}
                  onChange={(e) =>
                    onSecondaryConfigChange({ ...secondaryConfig, name: e.target.value })
                  }
                  placeholder="Groq"
                  className="h-8 w-full rounded-[3px] border border-[#1E261E] bg-[#101410] px-2.5 font-mono text-xs text-white placeholder:text-[#556355] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="md:col-span-4">
                <label className="mb-1 block font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                  Base URL
                </label>
                <input
                  type="url"
                  value={secondaryConfig.base_url}
                  onChange={(e) =>
                    onSecondaryConfigChange({ ...secondaryConfig, base_url: e.target.value })
                  }
                  placeholder="https://api.groq.com/openai/v1"
                  className="h-8 w-full rounded-[3px] border border-[#1E261E] bg-[#101410] px-2.5 font-mono text-xs text-white placeholder:text-[#556355] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="md:col-span-3">
                <label className="mb-1 block font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                  Model ID
                </label>
                <input
                  type="text"
                  value={secondaryConfig.model}
                  onChange={(e) =>
                    onSecondaryConfigChange({ ...secondaryConfig, model: e.target.value })
                  }
                  placeholder="llama-3.3-70b-versatile"
                  className="h-8 w-full rounded-[3px] border border-[#1E261E] bg-[#101410] px-2.5 font-mono text-xs text-white placeholder:text-[#556355] focus:border-[#00E5FF] focus:outline-none"
                />
              </div>

              <div className="md:col-span-3">
                <label className="mb-1 block font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                  API Key (session only)
                </label>
                <div className="relative flex items-center">
                  <input
                    type={showSecondaryKey ? 'text' : 'password'}
                    value={secondaryApiKey}
                    onChange={(e) => onSecondaryApiKeyChange(e.target.value)}
                    placeholder={
                      SECONDARY_TEMPLATES.find((t) => t.name === secondaryConfig.name)
                        ?.placeholderKey ?? 'sk-...'
                    }
                    autoComplete="off"
                    spellCheck={false}
                    className="h-8 w-full rounded-[3px] border border-[#1E261E] bg-[#101410] pl-2.5 pr-8 font-mono text-xs text-white placeholder:text-[#556355] focus:border-[#00E5FF] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecondaryKey((v) => !v)}
                    className="absolute right-2 text-[#7A8A7A] hover:text-white"
                    title={showSecondaryKey ? 'Hide key' : 'Show key'}
                  >
                    {showSecondaryKey ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
