export type PanelTarget = 'nim' | 'secondary';

export type ErrorCode =
  | 'AUTH_INVALID'
  | 'RATE_LIMITED_429'
  | 'MODEL_UNAVAILABLE'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_ERROR';

export type TruncationStage = 'reasoning' | 'answer';

export interface CuratedModel {
  id: string;
  label: string;
  shortName: string;
  role: string;
}

export interface NimModel {
  id: string;
  owned_by: string;
}

export interface ModelsApiResponse {
  status: string;
  count: number;
  models: NimModel[];
  model_ids: string[];
}

export interface SecondaryProviderConfig {
  name: string;
  base_url: string;
  model: string;
}

export interface SecondaryTemplate {
  id: string;
  name: string;
  base_url: string;
  defaultModel: string;
  placeholderKey: string;
}

export interface PresetPrompt {
  id: string;
  title: string;
  shortTag: string;
  description: string;
  systemPrompt: string;
  userPrompt: string;
  validateJson: boolean;
}

export interface JsonValidationResult {
  valid: boolean;
  reason?: string;
  formattedPreview?: string;
}

export interface RouteEvent {
  request_id: string;
  hop: number;
  stage: 'primary' | 'fallback' | 'retry';
  provider: PanelTarget;
  provider_name: string;
  model: string;
  status: 'attempting' | 'ok' | 'rate_limited' | 'error';
  http_status: number | null;
  latency_ms: number | null;
  error_code: ErrorCode | null;
  retry_after: string | null;
  retry_after_seconds: number | null;
  detail: string;
}

export interface ThroughputPoint {
  elapsedMs: number;
  tps: number;
}

export type PanelRunStatus = 'idle' | 'streaming' | 'done' | 'error';

export interface PanelState {
  target: PanelTarget;
  selectedModel: string;
  status: PanelRunStatus;
  requestId: string | null;
  httpStatus: number | null;
  primaryStatus: number | null;
  providerName: string;
  activeModel: string;
  reasoningContent: string;
  content: string;
  ttftMs: number | null;
  firstAnswerMs: number | null;
  reasoningMs: number;
  generationMs: number;
  itlMs: number | null;
  totalMs: number;
  totalTimeS: number;
  elapsedLiveS: number;
  reasoningTokens: number;
  answerTokens: number;
  totalTokens: number;
  usageSource: 'upstream' | 'estimated';
  tokensPerSec: number;
  finishReason: string | null;
  truncated: boolean;
  truncationStage: TruncationStage | null;
  maxTokens: number;
  rateLimited: boolean;
  fallbackTriggered: boolean;
  retryAfter: string | null;
  retryAfterSeconds: number | null;
  errorCode: ErrorCode | null;
  errorMessage: string | null;
  noticeMessage: string | null;
  jsonValidation: JsonValidationResult | null;
  routeEvents: RouteEvent[];
  tpsHistory: ThroughputPoint[];
}

export interface SseRouteEvent extends RouteEvent {
  type: 'route_event';
}

export interface SseMetaEvent {
  type: 'meta';
  request_id: string;
  provider: PanelTarget;
  provider_name: string;
  model: string;
  http_status: number;
  primary_status: number | null;
  rate_limited: boolean;
  fallback_triggered: boolean;
}

export interface SseDeltaEvent {
  type: 'reasoning' | 'content';
  delta: string;
}

export interface SseRateLimitEvent {
  type: 'rate_limit';
  request_id: string;
  error_code: ErrorCode;
  http_status: number;
  primary_status: number;
  retry_after: string | null;
  retry_after_seconds: number | null;
  fallback_attempting: boolean;
  provider: PanelTarget;
  model: string;
  message: string;
}

export interface SseErrorEvent {
  type: 'error';
  request_id?: string;
  error_code?: ErrorCode;
  http_status: number;
  primary_status?: number | null;
  retry_after?: string | null;
  retry_after_seconds?: number | null;
  provider?: PanelTarget;
  provider_name?: string;
  model?: string;
  rate_limited?: boolean;
  fallback_triggered?: boolean;
  total_ms?: number;
  total_time_s?: number;
  message: string;
}

export interface SseDoneEvent {
  type: 'done';
  request_id: string;
  provider: PanelTarget;
  provider_name: string;
  model: string;
  http_status: number;
  primary_status: number | null;
  rate_limited: boolean;
  fallback_triggered: boolean;
  ttft_ms: number | null;
  first_answer_ms: number | null;
  reasoning_ms: number;
  generation_ms: number;
  itl_ms: number | null;
  total_ms: number;
  total_time_s: number;
  reasoning_tokens: number;
  answer_tokens: number;
  total_tokens: number;
  output_tokens_est: number;
  reasoning_tokens_est: number;
  usage_source: 'upstream' | 'estimated';
  tokens_per_sec: number;
  finish_reason: string | null;
  truncated: boolean;
  truncation_stage: TruncationStage | null;
  max_tokens: number;
  usage?: Record<string, unknown> | null;
}

export type SseEvent =
  | SseRouteEvent
  | SseMetaEvent
  | SseDeltaEvent
  | SseRateLimitEvent
  | SseErrorEvent
  | SseDoneEvent;

export interface BurstCallResult {
  index: number;
  requestId: string | null;
  status: 'running' | 'ok' | 'rate_limited' | 'error';
  httpStatus: number | null;
  primaryStatus: number | null;
  providerName: string;
  model: string;
  ttftMs: number | null;
  totalTimeS: number | null;
  tokensPerSec: number | null;
  finishReason: string | null;
  truncated: boolean;
  rateLimited: boolean;
  fallbackTriggered: boolean;
  errorCode: ErrorCode | null;
  note: string;
}

export interface LedgerRunEntry {
  id: string;
  timestamp: string;
  panel: 'A' | 'B';
  requestId: string | null;
  providerName: string;
  model: string;
  enableThinking: boolean;
  maxTokens: number;
  ttftMs: number | null;
  firstAnswerMs: number | null;
  totalTimeS: number;
  tokensPerSec: number;
  totalTokens: number;
  finishReason: string | null;
  truncated: boolean;
  jsonStatus: 'PASS' | 'FAIL' | 'N/A';
  rateLimited: boolean;
  fallbackTriggered: boolean;
  httpStatus: number | null;
  errorCode: ErrorCode | null;
}

export interface ModelMetricsSummary {
  model: string;
  runs: number;
  ok_runs: number;
  p50_ttft_ms: number | null;
  p95_ttft_ms: number | null;
  mean_tokens_per_sec: number | null;
  rate_limited_429_count: number;
  fallback_count: number;
  truncation_count: number;
}

export interface MetricsSummary {
  status: string;
  total_runs: number;
  successful_runs: number;
  error_runs: number;
  p50_ttft_ms: number | null;
  p95_ttft_ms: number | null;
  mean_ttft_ms: number | null;
  mean_tokens_per_sec: number | null;
  rate_limited_429_count: number;
  fallback_count: number;
  truncation_count: number;
  per_model: ModelMetricsSummary[];
}
