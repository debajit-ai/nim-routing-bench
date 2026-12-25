import { useCallback, useEffect, useRef, useState } from 'react';
import { ArenaPanel } from './components/ArenaPanel';
import { BenchmarkLedger, type LedgerTab } from './components/BenchmarkLedger';
import { ConfigBar } from './components/ConfigBar';
import { DeltaBanner } from './components/DeltaBanner';
import { PromptBar } from './components/PromptBar';
import { WorkspaceDrawer } from './components/WorkspaceDrawer';
import { CURATED_MODELS, PRESET_PROMPTS, SECONDARY_TEMPLATES } from './data/presets';
import {
  fetchMetricsSummary,
  resetMetricsSummary,
  streamChat,
  testNimConnection,
} from './lib/api';
import { validateStrictJson } from './lib/jsonValidator';
import type {
  BurstCallResult,
  LedgerRunEntry,
  MetricsSummary,
  NimModel,
  PanelState,
  PanelTarget,
  PresetPrompt,
  SecondaryProviderConfig,
} from './types';

const STORAGE_NIM_KEY = 'nim_bench_api_key';
const STORAGE_SECONDARY_KEY = 'nim_bench_secondary_key';
const STORAGE_SECONDARY_CFG = 'nim_bench_secondary_cfg';
const STORAGE_FALLBACK = 'nim_bench_auto_fallback';

function createInitialPanel(target: PanelTarget, model: string, maxTokens = 4096): PanelState {
  return {
    target,
    selectedModel: model,
    status: 'idle',
    requestId: null,
    httpStatus: null,
    primaryStatus: null,
    providerName: target === 'nim' ? 'NVIDIA NIM' : 'Secondary',
    activeModel: model,
    reasoningContent: '',
    content: '',
    ttftMs: null,
    firstAnswerMs: null,
    reasoningMs: 0,
    generationMs: 0,
    itlMs: null,
    totalMs: 0,
    totalTimeS: 0,
    elapsedLiveS: 0,
    reasoningTokens: 0,
    answerTokens: 0,
    totalTokens: 0,
    usageSource: 'estimated',
    tokensPerSec: 0,
    finishReason: null,
    truncated: false,
    truncationStage: null,
    maxTokens,
    rateLimited: false,
    fallbackTriggered: false,
    retryAfter: null,
    retryAfterSeconds: null,
    errorCode: null,
    errorMessage: null,
    noticeMessage: null,
    jsonValidation: null,
    routeEvents: [],
    tpsHistory: [],
  };
}

function loadSecondaryConfig(): SecondaryProviderConfig {
  try {
    const raw = sessionStorage.getItem(STORAGE_SECONDARY_CFG);
    if (raw) {
      const parsed = JSON.parse(raw) as SecondaryProviderConfig;
      if (parsed && typeof parsed.base_url === 'string') {
        return {
          name: parsed.name || 'Groq',
          base_url: parsed.base_url,
          model: parsed.model || '',
        };
      }
    }
  } catch {
    // Ignore storage parse error
  }
  const groq = SECONDARY_TEMPLATES[0];
  return {
    name: groq.name,
    base_url: groq.base_url,
    model: groq.defaultModel,
  };
}

function nowTimeLabel(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

export default function App() {
  const [nimApiKey, setNimApiKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem(STORAGE_NIM_KEY) ?? '';
    } catch {
      return '';
    }
  });

  const [secondaryApiKey, setSecondaryApiKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem(STORAGE_SECONDARY_KEY) ?? '';
    } catch {
      return '';
    }
  });

  const [secondaryConfig, setSecondaryConfig] = useState<SecondaryProviderConfig>(
    loadSecondaryConfig,
  );

  const [autoFallbackOn429, setAutoFallbackOn429] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(STORAGE_FALLBACK) === 'true';
    } catch {
      return false;
    }
  });

  const [connectionStatus, setConnectionStatus] = useState<
    'idle' | 'testing' | 'connected' | 'error'
  >('idle');
  const [liveModels, setLiveModels] = useState<NimModel[]>([]);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const firstPreset = PRESET_PROMPTS[0];
  const [activePresetId, setActivePresetId] = useState<string | null>(firstPreset.id);
  const [systemPrompt, setSystemPrompt] = useState<string>(firstPreset.systemPrompt);
  const [userPrompt, setUserPrompt] = useState<string>(firstPreset.userPrompt);
  const [temperature, setTemperature] = useState<number>(0.2);
  const [maxTokens, setMaxTokens] = useState<number>(4096);
  const [enableThinking, setEnableThinking] = useState<boolean>(true);
  const [validateJson, setValidateJson] = useState<boolean>(firstPreset.validateJson);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'system' | 'catalog'>('catalog');

  const [panelA, setPanelA] = useState<PanelState>(() =>
    createInitialPanel('nim', CURATED_MODELS[0].id),
  );
  const [panelB, setPanelB] = useState<PanelState>(() =>
    createInitialPanel('nim', CURATED_MODELS[1].id),
  );

  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerTab, setLedgerTab] = useState<LedgerTab>('history');
  const [runHistory, setRunHistory] = useState<LedgerRunEntry[]>([]);
  const [sessionMetrics, setSessionMetrics] = useState<MetricsSummary | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);

  const [burstResults, setBurstResults] = useState<BurstCallResult[]>([]);
  const [isBurstRunning, setIsBurstRunning] = useState(false);

  const abortARef = useRef<AbortController | null>(null);
  const abortBRef = useRef<AbortController | null>(null);
  const abortBurstRef = useRef<AbortController | null>(null);
  const startARef = useRef<number>(0);
  const startBRef = useRef<number>(0);

  // Session-only credential persistence
  useEffect(() => {
    try {
      if (nimApiKey) sessionStorage.setItem(STORAGE_NIM_KEY, nimApiKey);
      else sessionStorage.removeItem(STORAGE_NIM_KEY);
    } catch {
      // Ignore storage errors
    }
  }, [nimApiKey]);

  useEffect(() => {
    try {
      if (secondaryApiKey) sessionStorage.setItem(STORAGE_SECONDARY_KEY, secondaryApiKey);
      else sessionStorage.removeItem(STORAGE_SECONDARY_KEY);
    } catch {
      // Ignore storage errors
    }
  }, [secondaryApiKey]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_SECONDARY_CFG, JSON.stringify(secondaryConfig));
    } catch {
      // Ignore storage errors
    }
  }, [secondaryConfig]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_FALLBACK, String(autoFallbackOn429));
    } catch {
      // Ignore storage errors
    }
  }, [autoFallbackOn429]);

  const refreshMetrics = useCallback(async () => {
    setMetricsLoading(true);
    try {
      const data = await fetchMetricsSummary();
      setSessionMetrics(data);
    } catch {
      // Backend might be restarting; ignore silently
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  const handleResetMetrics = useCallback(async () => {
    try {
      await resetMetricsSummary();
      await refreshMetrics();
    } catch {
      // Ignore transient reset errors
    }
  }, [refreshMetrics]);

  useEffect(() => {
    void refreshMetrics();
  }, [refreshMetrics]);

  // Live elapsed timer for streaming panels
  const isStreamingA = panelA.status === 'streaming';
  const isStreamingB = panelB.status === 'streaming';

  useEffect(() => {
    if (!isStreamingA && !isStreamingB) return;
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (isStreamingA) {
        setPanelA((prev) =>
          prev.status === 'streaming'
            ? { ...prev, elapsedLiveS: (now - startARef.current) / 1000 }
            : prev,
        );
      }
      if (isStreamingB) {
        setPanelB((prev) =>
          prev.status === 'streaming'
            ? { ...prev, elapsedLiveS: (now - startBRef.current) / 1000 }
            : prev,
        );
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, [isStreamingA, isStreamingB]);

  const handleTestConnection = useCallback(async () => {
    if (!nimApiKey.trim()) return;
    setConnectionStatus('testing');
    setConnectionError(null);
    try {
      const res = await testNimConnection(nimApiKey);
      setLiveModels(res.models);
      setConnectionStatus('connected');
    } catch (err) {
      setConnectionStatus('error');
      setConnectionError(err instanceof Error ? err.message : 'Failed to connect');
    }
  }, [nimApiKey]);

  const handleSelectPreset = useCallback((preset: PresetPrompt) => {
    setActivePresetId(preset.id);
    setSystemPrompt(preset.systemPrompt);
    setUserPrompt(preset.userPrompt);
    setValidateJson(preset.validateJson);
  }, []);

  const openDrawer = useCallback((tab: 'system' | 'catalog') => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  }, []);

  const appendLedger = useCallback((entry: LedgerRunEntry) => {
    setRunHistory((prev) => [entry, ...prev].slice(0, 100));
  }, []);

  const runPanelStream = useCallback(
    async (
      panelKey: 'A' | 'B',
      target: PanelTarget,
      model: string,
      setPanel: React.Dispatch<React.SetStateAction<PanelState>>,
      startRef: React.MutableRefObject<number>,
      abortRef: React.MutableRefObject<AbortController | null>,
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const started = performance.now();
      startRef.current = started;
      let accContent = '';
      let accChars = 0;
      let firstTokenRecorded = false;
      let firstAnswerRecorded = false;
      let lastSparkSample = 0;

      const activeModel = target === 'nim' ? model : secondaryConfig.model || model;
      const initialProviderName = target === 'nim' ? 'NVIDIA NIM' : secondaryConfig.name || 'Secondary';

      setPanel({
        ...createInitialPanel(target, model, maxTokens),
        status: 'streaming',
        providerName: initialProviderName,
        activeModel,
      });

      const maybeSampleSparkline = () => {
        const now = performance.now();
        if (now - lastSparkSample < 140) return null;
        lastSparkSample = now;
        const elapsedMs = Math.max(1, now - started);
        const estTok = Math.max(1, Math.round(accChars / 4));
        const tps = Math.round((estTok / (elapsedMs / 1000)) * 10) / 10;
        return { elapsedMs: Math.round(elapsedMs), tps };
      };

      try {
        await streamChat(
          {
            target,
            model: activeModel,
            systemPrompt,
            userPrompt,
            temperature,
            maxTokens,
            enableThinking,
            nimApiKey,
            secondaryApiKey,
            autoFallbackOn429,
            secondaryProvider: secondaryConfig,
          },
          {
            onRouteEvent: (event) => {
              setPanel((prev) => ({
                ...prev,
                requestId: prev.requestId ?? event.request_id,
                routeEvents: [...prev.routeEvents, event],
              }));
            },
            onMeta: (event) => {
              setPanel((prev) => ({
                ...prev,
                requestId: event.request_id || prev.requestId,
                httpStatus: event.http_status,
                primaryStatus: event.primary_status,
                providerName: event.provider_name,
                activeModel: event.model,
                rateLimited: prev.rateLimited || event.rate_limited,
                fallbackTriggered: prev.fallbackTriggered || event.fallback_triggered,
              }));
            },
            onReasoning: (event) => {
              accChars += event.delta.length;
              let ttft: number | null = null;
              if (!firstTokenRecorded) {
                firstTokenRecorded = true;
                ttft = Math.round(performance.now() - started);
              }
              const sparkPt = maybeSampleSparkline();
              setPanel((prev) => ({
                ...prev,
                ttftMs: prev.ttftMs ?? ttft,
                reasoningContent: prev.reasoningContent + event.delta,
                tpsHistory: sparkPt ? [...prev.tpsHistory.slice(-48), sparkPt] : prev.tpsHistory,
              }));
            },
            onContent: (event) => {
              accContent += event.delta;
              accChars += event.delta.length;
              const now = performance.now();
              let ttft: number | null = null;
              let firstAns: number | null = null;
              if (!firstTokenRecorded) {
                firstTokenRecorded = true;
                ttft = Math.round(now - started);
              }
              if (!firstAnswerRecorded) {
                firstAnswerRecorded = true;
                firstAns = Math.round(now - started);
              }
              const sparkPt = maybeSampleSparkline();
              setPanel((prev) => ({
                ...prev,
                ttftMs: prev.ttftMs ?? ttft,
                firstAnswerMs: prev.firstAnswerMs ?? firstAns,
                content: prev.content + event.delta,
                tpsHistory: sparkPt ? [...prev.tpsHistory.slice(-48), sparkPt] : prev.tpsHistory,
              }));
            },
            onRateLimit: (event) => {
              setPanel((prev) => ({
                ...prev,
                requestId: event.request_id || prev.requestId,
                rateLimited: true,
                primaryStatus: 429,
                httpStatus: 429,
                retryAfter: event.retry_after,
                retryAfterSeconds: event.retry_after_seconds,
                noticeMessage: event.message,
              }));
            },
            onError: (event) => {
              const totalS = event.total_time_s ?? (performance.now() - started) / 1000;
              setPanel((prev) => ({
                ...prev,
                status: 'error',
                requestId: event.request_id ?? prev.requestId,
                errorCode: event.error_code ?? 'UPSTREAM_ERROR',
                httpStatus: event.http_status ?? prev.httpStatus,
                primaryStatus: event.primary_status ?? prev.primaryStatus,
                providerName: event.provider_name ?? prev.providerName,
                activeModel: event.model ?? prev.activeModel,
                rateLimited: prev.rateLimited || Boolean(event.rate_limited),
                fallbackTriggered: prev.fallbackTriggered || Boolean(event.fallback_triggered),
                retryAfter: event.retry_after ?? prev.retryAfter,
                retryAfterSeconds: event.retry_after_seconds ?? prev.retryAfterSeconds,
                totalMs: event.total_ms ?? Math.round(totalS * 1000),
                totalTimeS: totalS,
                errorMessage: event.message,
              }));
              appendLedger({
                id: `${Date.now()}-${panelKey}`,
                timestamp: nowTimeLabel(),
                panel: panelKey,
                requestId: event.request_id ?? null,
                providerName: event.provider_name ?? initialProviderName,
                model: event.model ?? activeModel,
                enableThinking,
                maxTokens,
                ttftMs: null,
                firstAnswerMs: null,
                totalTimeS: totalS,
                tokensPerSec: 0,
                totalTokens: 0,
                finishReason: null,
                truncated: false,
                jsonStatus: validateJson ? 'FAIL' : 'N/A',
                rateLimited: Boolean(event.rate_limited || event.http_status === 429),
                fallbackTriggered: Boolean(event.fallback_triggered),
                httpStatus: event.http_status ?? null,
                errorCode: event.error_code ?? 'UPSTREAM_ERROR',
              });
            },
            onDone: (event) => {
              const validation = validateJson ? validateStrictJson(accContent) : null;
              setPanel((prev) => ({
                ...prev,
                status: 'done',
                requestId: event.request_id || prev.requestId,
                httpStatus: event.http_status,
                primaryStatus: event.primary_status,
                providerName: event.provider_name,
                activeModel: event.model,
                rateLimited: prev.rateLimited || event.rate_limited,
                fallbackTriggered: prev.fallbackTriggered || event.fallback_triggered,
                ttftMs: event.ttft_ms ?? prev.ttftMs,
                firstAnswerMs: event.first_answer_ms ?? prev.firstAnswerMs,
                reasoningMs: event.reasoning_ms,
                generationMs: event.generation_ms,
                itlMs: event.itl_ms,
                totalMs: event.total_ms,
                totalTimeS: event.total_time_s,
                reasoningTokens: event.reasoning_tokens,
                answerTokens: event.answer_tokens,
                totalTokens: event.total_tokens,
                usageSource: event.usage_source,
                tokensPerSec: event.tokens_per_sec,
                finishReason: event.finish_reason,
                truncated: event.truncated,
                truncationStage: event.truncation_stage,
                maxTokens: event.max_tokens,
                jsonValidation: validation,
                tpsHistory: [
                  ...prev.tpsHistory.slice(-48),
                  { elapsedMs: Math.round(event.total_ms), tps: event.tokens_per_sec },
                ],
              }));
              appendLedger({
                id: `${Date.now()}-${panelKey}-${event.request_id}`,
                timestamp: nowTimeLabel(),
                panel: panelKey,
                requestId: event.request_id,
                providerName: event.provider_name,
                model: event.model,
                enableThinking,
                maxTokens: event.max_tokens,
                ttftMs: event.ttft_ms,
                firstAnswerMs: event.first_answer_ms,
                totalTimeS: event.total_time_s,
                tokensPerSec: event.tokens_per_sec,
                totalTokens: event.total_tokens,
                finishReason: event.finish_reason,
                truncated: event.truncated,
                jsonStatus: validation ? (validation.valid ? 'PASS' : 'FAIL') : 'N/A',
                rateLimited: event.rate_limited,
                fallbackTriggered: event.fallback_triggered,
                httpStatus: event.http_status,
                errorCode: null,
              });
            },
          },
          controller.signal,
        );
      } catch (err) {
        if (controller.signal.aborted) {
          setPanel((prev) => ({
            ...prev,
            status: prev.content ? 'done' : 'idle',
            totalTimeS: (performance.now() - started) / 1000,
            totalMs: Math.round(performance.now() - started),
            noticeMessage: 'Stream aborted by user.',
          }));
          return;
        }
        setPanel((prev) => ({
          ...prev,
          status: 'error',
          errorCode: 'UPSTREAM_ERROR',
          totalTimeS: (performance.now() - started) / 1000,
          errorMessage: err instanceof Error ? err.message : 'Unexpected streaming error',
        }));
      }
    },
    [
      appendLedger,
      autoFallbackOn429,
      enableThinking,
      maxTokens,
      nimApiKey,
      secondaryApiKey,
      secondaryConfig,
      systemPrompt,
      temperature,
      userPrompt,
      validateJson,
    ],
  );

  const handleRunArena = useCallback(() => {
    void Promise.all([
      runPanelStream('A', 'nim', panelA.selectedModel, setPanelA, startARef, abortARef),
      runPanelStream('B', panelB.target, panelB.selectedModel, setPanelB, startBRef, abortBRef),
    ]).finally(() => {
      void refreshMetrics();
    });
  }, [panelA.selectedModel, panelB.selectedModel, panelB.target, refreshMetrics, runPanelStream]);

  const handleStopArena = useCallback(() => {
    abortARef.current?.abort();
    abortBRef.current?.abort();
  }, []);

  const handleStopBurst = useCallback(() => {
    abortBurstRef.current?.abort();
    setIsBurstRunning(false);
  }, []);

  const handleRunBurst = useCallback(async () => {
    abortBurstRef.current?.abort();
    const controller = new AbortController();
    abortBurstRef.current = controller;

    const model = panelA.selectedModel;
    const count = 5;
    setIsBurstRunning(true);
    setLedgerTab('burst');
    setLedgerOpen(true);
    setBurstResults(
      Array.from({ length: count }, (_, idx) => ({
        index: idx + 1,
        requestId: null,
        status: 'running',
        httpStatus: null,
        primaryStatus: null,
        providerName: 'NVIDIA NIM',
        model,
        ttftMs: null,
        totalTimeS: null,
        tokensPerSec: null,
        finishReason: null,
        truncated: false,
        rateLimited: false,
        fallbackTriggered: false,
        errorCode: null,
        note: 'Dispatching...',
      })),
    );

    const updateRow = (idx: number, patch: Partial<BurstCallResult>) => {
      setBurstResults((prev) =>
        prev.map((row) => (row.index === idx + 1 ? { ...row, ...patch } : row)),
      );
    };

    const calls = Array.from({ length: count }, async (_, idx) => {
      const started = performance.now();
      let snippet = '';
      try {
        await streamChat(
          {
            target: 'nim',
            model,
            systemPrompt: systemPrompt || 'Be extremely concise.',
            userPrompt: userPrompt.slice(0, 600) || 'Reply with OK and one short sentence.',
            temperature,
            maxTokens: Math.min(maxTokens, 512),
            enableThinking,
            nimApiKey,
            secondaryApiKey,
            autoFallbackOn429,
            secondaryProvider: secondaryConfig,
          },
          {
            onRouteEvent: (event) => {
              updateRow(idx, { requestId: event.request_id });
            },
            onMeta: (event) => {
              updateRow(idx, {
                requestId: event.request_id,
                httpStatus: event.http_status,
                primaryStatus: event.primary_status,
                providerName: event.provider_name,
                model: event.model,
                rateLimited: event.rate_limited,
                fallbackTriggered: event.fallback_triggered,
                note: event.fallback_triggered
                  ? `Rerouted → ${event.provider_name}`
                  : 'Streaming...',
              });
            },
            onContent: (event) => {
              if (snippet.length < 80) snippet += event.delta;
            },
            onRateLimit: (event) => {
              updateRow(idx, {
                requestId: event.request_id,
                rateLimited: true,
                primaryStatus: 429,
                httpStatus: 429,
                errorCode: event.error_code,
                note: event.fallback_attempting
                  ? '429 hit → retrying secondary...'
                  : '429 rate limited',
              });
            },
            onError: (event) => {
              updateRow(idx, {
                requestId: event.request_id ?? null,
                status:
                  event.rate_limited || event.http_status === 429 ? 'rate_limited' : 'error',
                httpStatus: event.http_status,
                primaryStatus: event.primary_status ?? null,
                providerName: event.provider_name ?? 'NVIDIA NIM',
                model: event.model ?? model,
                rateLimited: Boolean(event.rate_limited || event.http_status === 429),
                fallbackTriggered: Boolean(event.fallback_triggered),
                errorCode: event.error_code ?? 'UPSTREAM_ERROR',
                totalTimeS: event.total_time_s ?? (performance.now() - started) / 1000,
                note: event.message,
              });
            },
            onDone: (event) => {
              updateRow(idx, {
                requestId: event.request_id,
                status: 'ok',
                httpStatus: event.http_status,
                primaryStatus: event.primary_status,
                providerName: event.provider_name,
                model: event.model,
                ttftMs: event.ttft_ms,
                totalTimeS: event.total_time_s,
                tokensPerSec: event.tokens_per_sec,
                finishReason: event.finish_reason,
                truncated: event.truncated,
                rateLimited: event.rate_limited,
                fallbackTriggered: event.fallback_triggered,
                note: snippet.trim().replace(/\s+/g, ' ').slice(0, 72) || 'Completed',
              });
            },
          },
          controller.signal,
        );
      } catch (err) {
        updateRow(idx, {
          status: 'error',
          totalTimeS: (performance.now() - started) / 1000,
          note: controller.signal.aborted
            ? 'Aborted'
            : err instanceof Error
              ? err.message
              : 'Request failed',
        });
      }
    });

    await Promise.allSettled(calls);
    setIsBurstRunning(false);
    void refreshMetrics();
  }, [
    autoFallbackOn429,
    enableThinking,
    maxTokens,
    nimApiKey,
    panelA.selectedModel,
    refreshMetrics,
    secondaryApiKey,
    secondaryConfig,
    systemPrompt,
    temperature,
    userPrompt,
  ]);

  const isRunning = isStreamingA || isStreamingB;
  const canRun =
    Boolean(userPrompt.trim()) &&
    (Boolean(nimApiKey.trim()) ||
      (panelB.target === 'secondary' && Boolean(secondaryApiKey.trim())));

  return (
    <div className="hud-backdrop min-h-screen text-[#F2F6F2]">
      <ConfigBar
        nimApiKey={nimApiKey}
        onNimApiKeyChange={setNimApiKey}
        onTestConnection={handleTestConnection}
        connectionStatus={connectionStatus}
        modelCount={liveModels.length}
        connectionError={connectionError}
        secondaryConfig={secondaryConfig}
        onSecondaryConfigChange={setSecondaryConfig}
        secondaryApiKey={secondaryApiKey}
        onSecondaryApiKeyChange={setSecondaryApiKey}
        autoFallbackOn429={autoFallbackOn429}
        onAutoFallbackChange={setAutoFallbackOn429}
        hasSystemPrompt={Boolean(systemPrompt.trim())}
        onOpenDrawer={openDrawer}
      />

      <WorkspaceDrawer
        open={drawerOpen}
        activeTab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => setDrawerOpen(false)}
        systemPrompt={systemPrompt}
        onSystemPromptChange={(v) => {
          setSystemPrompt(v);
          setActivePresetId(null);
        }}
        liveModels={liveModels}
        panelAModel={panelA.selectedModel}
        panelBModel={panelB.selectedModel}
        onAssignPanelA={(modelId) => {
          setPanelA((prev) => ({ ...prev, selectedModel: modelId, activeModel: modelId }));
          setDrawerOpen(false);
        }}
        onAssignPanelB={(modelId) => {
          setPanelB((prev) => ({
            ...prev,
            target: 'nim',
            providerName: 'NVIDIA NIM',
            selectedModel: modelId,
            activeModel: modelId,
          }));
          setDrawerOpen(false);
        }}
      />

      <main className="mx-auto flex max-w-[1640px] flex-col gap-3 px-4 py-3.5 sm:px-6">
        <PromptBar
          activePresetId={activePresetId}
          onSelectPreset={handleSelectPreset}
          hasSystemPrompt={Boolean(systemPrompt.trim())}
          onOpenSystemDrawer={() => openDrawer('system')}
          userPrompt={userPrompt}
          onUserPromptChange={(v) => {
            setUserPrompt(v);
            setActivePresetId(null);
          }}
          temperature={temperature}
          onTemperatureChange={setTemperature}
          maxTokens={maxTokens}
          onMaxTokensChange={setMaxTokens}
          enableThinking={enableThinking}
          onEnableThinkingChange={setEnableThinking}
          validateJson={validateJson}
          onValidateJsonChange={setValidateJson}
          isRunning={isRunning}
          isBurstRunning={isBurstRunning}
          canRun={canRun}
          onRunArena={handleRunArena}
          onStopArena={handleStopArena}
          onRunBurst={handleRunBurst}
          onStopBurst={handleStopBurst}
        />

        {/* Side-by-Side Comparison Delta Pill */}
        <DeltaBanner panelA={panelA} panelB={panelB} />

        {/* Dual Arena Panels */}
        <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
          <ArenaPanel
            label="PANEL A"
            state={panelA}
            liveModels={liveModels}
            secondaryConfig={secondaryConfig}
            secondaryApiKeyPresent={Boolean(secondaryApiKey.trim())}
            validateJson={validateJson}
            onModelChange={(model) =>
              setPanelA((prev) => ({ ...prev, selectedModel: model, activeModel: model }))
            }
          />
          <ArenaPanel
            label="PANEL B"
            allowTargetSwitch
            state={panelB}
            liveModels={liveModels}
            secondaryConfig={secondaryConfig}
            secondaryApiKeyPresent={Boolean(secondaryApiKey.trim())}
            validateJson={validateJson}
            onTargetChange={(target) =>
              setPanelB((prev) => ({
                ...prev,
                target,
                providerName:
                  target === 'nim' ? 'NVIDIA NIM' : secondaryConfig.name || 'Secondary',
                selectedModel:
                  target === 'nim'
                    ? CURATED_MODELS.some((m) => m.id === prev.selectedModel) ||
                      liveModels.some((m) => m.id === prev.selectedModel)
                      ? prev.selectedModel
                      : CURATED_MODELS[1].id
                    : secondaryConfig.model || prev.selectedModel,
              }))
            }
            onModelChange={(model) =>
              setPanelB((prev) => ({ ...prev, selectedModel: model, activeModel: model }))
            }
          />
        </section>

        {/* Collapsible Bottom Benchmark Ledger */}
        <BenchmarkLedger
          open={ledgerOpen}
          onToggleOpen={() => setLedgerOpen((v) => !v)}
          activeTab={ledgerTab}
          onTabChange={setLedgerTab}
          runs={runHistory}
          onClearRuns={() => setRunHistory([])}
          metrics={sessionMetrics}
          metricsLoading={metricsLoading}
          onRefreshMetrics={() => void refreshMetrics()}
          onResetMetrics={() => void handleResetMetrics()}
          burstResults={burstResults}
          isBurstRunning={isBurstRunning}
          burstTargetModel={panelA.selectedModel}
        />

        <footer className="pb-4 pt-1 text-center font-mono text-[10px] tracking-[0.06em] text-[#5F6F5F]">
          Pooled FastAPI SSE Gateway (`/api/nim/*`, `/api/metrics/*`) · Keys remain in browser memory / sessionStorage and are never logged or saved · `build.nvidia.com` free endpoints are for non-commercial prototyping.
        </footer>
      </main>
    </div>
  );
}
