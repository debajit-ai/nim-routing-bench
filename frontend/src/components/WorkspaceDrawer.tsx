import { useMemo, useState } from 'react';
import { Layers, Search, Sparkles, TerminalSquare, X } from 'lucide-react';
import { CURATED_MODELS } from '../data/presets';
import type { NimModel } from '../types';

interface WorkspaceDrawerProps {
  open: boolean;
  activeTab: 'system' | 'catalog';
  onTabChange: (tab: 'system' | 'catalog') => void;
  onClose: () => void;
  systemPrompt: string;
  onSystemPromptChange: (value: string) => void;
  liveModels: NimModel[];
  panelAModel: string;
  panelBModel: string;
  onAssignPanelA: (modelId: string) => void;
  onAssignPanelB: (modelId: string) => void;
}

export function WorkspaceDrawer({
  open,
  activeTab,
  onTabChange,
  onClose,
  systemPrompt,
  onSystemPromptChange,
  liveModels,
  panelAModel,
  panelBModel,
  onAssignPanelA,
  onAssignPanelB,
}: WorkspaceDrawerProps) {
  const [query, setQuery] = useState('');

  const filteredLive = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return liveModels;
    return liveModels.filter(
      (m) => m.id.toLowerCase().includes(q) || m.owned_by.toLowerCase().includes(q),
    );
  }, [liveModels, query]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-label="System Prompt and Model Catalog"
        className="relative z-10 flex h-full w-full max-w-[500px] flex-col border-l border-[#1E261E] bg-[#080B08] shadow-2xl"
      >
        {/* Top 2px NVIDIA Green Trim */}
        <div className="h-[2px] w-full bg-[#76B900]" />

        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-[#1E261E] bg-[#0A0D0A] px-4 py-3">
          <div className="flex items-center gap-1 rounded-[3px] border border-[#1E261E] bg-[#030403] p-0.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => onTabChange('system')}
              className={`inline-flex items-center gap-1.5 rounded-[2px] px-2.5 py-1 transition ${
                activeTab === 'system'
                  ? 'bg-[#76B900]/20 text-[#9EFF00]'
                  : 'text-[#7A8A7A] hover:text-zinc-200'
              }`}
            >
              <TerminalSquare className="h-3.5 w-3.5 text-[#76B900]" />
              System Prompt
            </button>
            <button
              type="button"
              onClick={() => onTabChange('catalog')}
              className={`inline-flex items-center gap-1.5 rounded-[2px] px-2.5 py-1 transition ${
                activeTab === 'catalog'
                  ? 'bg-[#76B900]/20 text-[#9EFF00]'
                  : 'text-[#7A8A7A] hover:text-zinc-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-[#76B900]" />
              Model Catalog ({CURATED_MODELS.length + liveModels.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] border border-[#1E261E] bg-[#101410] p-1.5 text-[#7A8A7A] hover:border-[#2F3D2F] hover:text-white"
            title="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Content */}
        {activeTab === 'system' ? (
          <div className="flex flex-1 flex-col gap-3 p-4">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                Shared System Instruction (Panel A + Panel B)
              </span>
              {systemPrompt && (
                <button
                  type="button"
                  onClick={() => onSystemPromptChange('')}
                  className="font-mono text-[10px] text-[#7A8A7A] hover:text-[#FF3B3B]"
                >
                  Clear
                </button>
              )}
            </div>
            <textarea
              value={systemPrompt}
              onChange={(e) => onSystemPromptChange(e.target.value)}
              rows={10}
              placeholder="Optional system instruction prepended to both arena panels..."
              className="w-full flex-1 resize-none rounded-[3px] border border-[#1E261E] bg-[#050705] p-3 font-mono text-xs leading-relaxed text-zinc-100 placeholder:text-[#556355] focus:border-[#76B900] focus:outline-none"
            />
            <p className="font-mono text-[11px] text-[#7A8A7A]">
              Changes apply immediately to the next Side-by-Side or Burst run. Selecting a benchmark preset updates this field automatically.
            </p>
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="border-b border-[#1E261E] p-3">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#7A8A7A]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter models (e.g. nemotron, llama, qwen, deepseek)..."
                  className="h-8 w-full rounded-[3px] border border-[#1E261E] bg-[#101410] pl-8 pr-3 font-mono text-xs text-white placeholder:text-[#556355] focus:border-[#76B900] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-3">
              {/* Curated Models */}
              <div>
                <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                  <Sparkles className="h-3 w-3 text-[#76B900]" />
                  Curated Quick-Select (NVIDIA NIM)
                </div>
                <div className="space-y-1.5">
                  {CURATED_MODELS.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-[3px] border border-[#1E261E] bg-[#0A0D0A] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-xs text-white">{m.id}</div>
                        <div className="text-[10px] text-[#7A8A7A]">{m.role}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onAssignPanelA(m.id)}
                          className={`rounded-[2px] border px-2 py-0.5 font-mono text-[10px] transition ${
                            panelAModel === m.id
                              ? 'border-[#76B900] bg-[#76B900]/20 text-[#9EFF00]'
                              : 'border-[#1E261E] bg-[#101410] text-[#7A8A7A] hover:border-[#2F3D2F] hover:text-white'
                          }`}
                        >
                          Set A
                        </button>
                        <button
                          type="button"
                          onClick={() => onAssignPanelB(m.id)}
                          className={`rounded-[2px] border px-2 py-0.5 font-mono text-[10px] transition ${
                            panelBModel === m.id
                              ? 'border-[#76B900] bg-[#76B900]/20 text-[#9EFF00]'
                              : 'border-[#1E261E] bg-[#101410] text-[#7A8A7A] hover:border-[#2F3D2F] hover:text-white'
                          }`}
                        >
                          Set B
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Live Catalog */}
              <div>
                <div className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-[#7A8A7A]">
                  <span>Live Catalog (/api/nim/models)</span>
                  <span className="tabular-nums">{filteredLive.length} shown</span>
                </div>
                {liveModels.length === 0 ? (
                  <div className="rounded-[3px] border border-dashed border-[#1E261E] bg-[#0A0D0A] p-4 text-center font-mono text-xs text-[#7A8A7A]">
                    Enter your NVIDIA NIM API key in the top bar and click{' '}
                    <span className="text-[#9EFF00]">Test Connection</span> to load the live catalog.
                  </div>
                ) : filteredLive.length === 0 ? (
                  <div className="rounded-[3px] border border-[#1E261E] bg-[#0A0D0A] p-4 text-center font-mono text-xs text-[#7A8A7A]">
                    No models match &ldquo;{query}&rdquo;.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {filteredLive.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 rounded-[3px] border border-[#1A221A] bg-[#0A0D0A] px-2.5 py-1.5 hover:border-[#2B382B]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-mono text-[11px] text-zinc-200">{m.id}</div>
                          <div className="font-mono text-[9px] text-[#5F6F5F]">{m.owned_by}</div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAssignPanelA(m.id)}
                            className={`rounded-[2px] border px-2 py-0.5 font-mono text-[10px] transition ${
                              panelAModel === m.id
                                ? 'border-[#76B900] bg-[#76B900]/20 text-[#9EFF00]'
                                : 'border-[#1E261E] bg-[#101410] text-[#7A8A7A] hover:border-[#2F3D2F] hover:text-white'
                            }`}
                          >
                            A
                          </button>
                          <button
                            type="button"
                            onClick={() => onAssignPanelB(m.id)}
                            className={`rounded-[2px] border px-2 py-0.5 font-mono text-[10px] transition ${
                              panelBModel === m.id
                                ? 'border-[#76B900] bg-[#76B900]/20 text-[#9EFF00]'
                                : 'border-[#1E261E] bg-[#101410] text-[#7A8A7A] hover:border-[#2F3D2F] hover:text-white'
                            }`}
                          >
                            B
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
