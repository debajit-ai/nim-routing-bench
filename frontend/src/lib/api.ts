import type {
  MetricsSummary,
  ModelsApiResponse,
  PanelTarget,
  SecondaryProviderConfig,
  SseDeltaEvent,
  SseDoneEvent,
  SseErrorEvent,
  SseEvent,
  SseMetaEvent,
  SseRateLimitEvent,
  SseRouteEvent,
} from '../types';

export async function testNimConnection(nimApiKey: string): Promise<ModelsApiResponse> {
  const resp = await fetch('/api/nim/models', {
    method: 'GET',
    headers: {
      'X-NIM-API-Key': nimApiKey.trim(),
    },
  });

  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const data = (await resp.json()) as { detail?: string };
      if (data?.detail) {
        detail = data.detail;
      }
    } catch {
      // Keep fallback status string
    }
    throw new Error(detail);
  }

  return (await resp.json()) as ModelsApiResponse;
}

export async function fetchMetricsSummary(): Promise<MetricsSummary> {
  const resp = await fetch('/api/metrics/summary', { method: 'GET' });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  return (await resp.json()) as MetricsSummary;
}

export async function resetMetricsSummary(): Promise<void> {
  const resp = await fetch('/api/metrics/reset', { method: 'POST' });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
}

export interface StreamChatParams {
  target: PanelTarget;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  maxTokens: number;
  enableThinking: boolean;
  nimApiKey: string;
  secondaryApiKey: string;
  autoFallbackOn429: boolean;
  secondaryProvider: SecondaryProviderConfig | null;
}

export interface StreamChatCallbacks {
  onRouteEvent?: (event: SseRouteEvent) => void;
  onMeta?: (event: SseMetaEvent) => void;
  onReasoning?: (event: SseDeltaEvent) => void;
  onContent?: (event: SseDeltaEvent) => void;
  onRateLimit?: (event: SseRateLimitEvent) => void;
  onError?: (event: SseErrorEvent) => void;
  onDone?: (event: SseDoneEvent) => void;
}

function dispatchEvent(event: SseEvent, callbacks: StreamChatCallbacks): void {
  switch (event.type) {
    case 'route_event':
      callbacks.onRouteEvent?.(event);
      break;
    case 'meta':
      callbacks.onMeta?.(event);
      break;
    case 'reasoning':
      callbacks.onReasoning?.(event);
      break;
    case 'content':
      callbacks.onContent?.(event);
      break;
    case 'rate_limit':
      callbacks.onRateLimit?.(event);
      break;
    case 'error':
      callbacks.onError?.(event);
      break;
    case 'done':
      callbacks.onDone?.(event);
      break;
  }
}

export async function streamChat(
  params: StreamChatParams,
  callbacks: StreamChatCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (params.systemPrompt.trim()) {
    messages.push({ role: 'system', content: params.systemPrompt.trim() });
  }
  messages.push({ role: 'user', content: params.userPrompt });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.nimApiKey.trim()) {
    headers['X-NIM-API-Key'] = params.nimApiKey.trim();
  }
  if (params.secondaryApiKey.trim()) {
    headers['X-Secondary-API-Key'] = params.secondaryApiKey.trim();
  }

  const body = {
    target: params.target,
    model: params.model,
    messages,
    temperature: params.temperature,
    max_tokens: params.maxTokens,
    stream: true,
    enable_thinking: params.enableThinking,
    auto_fallback_on_429: params.autoFallbackOn429,
    secondary_provider:
      params.secondaryProvider &&
      params.secondaryProvider.base_url.trim() &&
      params.secondaryProvider.model.trim()
        ? {
            name: params.secondaryProvider.name.trim() || 'Secondary',
            base_url: params.secondaryProvider.base_url.trim(),
            model: params.secondaryProvider.model.trim(),
          }
        : null,
  };

  const resp = await fetch('/api/nim/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  const headerReqId = resp.headers.get('x-request-id') ?? undefined;

  if (!resp.ok) {
    let message = `HTTP ${resp.status}`;
    try {
      const data = (await resp.json()) as { detail?: string | Array<{ msg?: string }> };
      if (typeof data?.detail === 'string') {
        message = data.detail;
      } else if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
        message = data.detail[0].msg;
      }
    } catch {
      // Keep fallback message
    }
    callbacks.onError?.({
      type: 'error',
      request_id: headerReqId,
      error_code: resp.status === 401 || resp.status === 403 ? 'AUTH_INVALID' : 'UPSTREAM_ERROR',
      http_status: resp.status,
      primary_status: resp.status,
      rate_limited: resp.status === 429,
      fallback_triggered: false,
      message,
    });
    return;
  }

  if (!resp.body) {
    callbacks.onError?.({
      type: 'error',
      request_id: headerReqId,
      error_code: 'UPSTREAM_ERROR',
      http_status: 502,
      message: 'Backend returned an empty SSE stream.',
    });
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const lines = frame.split('\n');
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) {
            continue;
          }
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') {
            continue;
          }
          try {
            const event = JSON.parse(payload) as SseEvent;
            dispatchEvent(event, callbacks);
          } catch {
            // Skip malformed SSE frame
          }
        }
      }
    }

    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      const payload = tail.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        try {
          const event = JSON.parse(payload) as SseEvent;
          dispatchEvent(event, callbacks);
        } catch {
          // Ignore incomplete trailing frame
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
