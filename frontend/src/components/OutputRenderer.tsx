import { useMemo, useState } from 'react';
import { Check, Code2, Copy, FileText, Loader2 } from 'lucide-react';

interface OutputRendererProps {
  content: string;
  status: 'idle' | 'streaming' | 'done' | 'error';
  fallbackTriggered: boolean;
}

interface JsonToken {
  type: 'key' | 'string' | 'number' | 'boolean' | 'null' | 'punct' | 'plain';
  text: string;
}

function tokenizeJson(prettyJson: string): JsonToken[] {
  const regex =
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|[{}[\],:])/g;
  const tokens: JsonToken[] = [];
  let lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(prettyJson)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'plain', text: prettyJson.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('"')) {
      if (match[2]) {
        const colonIdx = raw.lastIndexOf(':');
        tokens.push({ type: 'key', text: raw.slice(0, colonIdx) });
        tokens.push({ type: 'punct', text: raw.slice(colonIdx) });
      } else {
        tokens.push({ type: 'string', text: raw });
      }
    } else if (raw === 'true' || raw === 'false') {
      tokens.push({ type: 'boolean', text: raw });
    } else if (raw === 'null') {
      tokens.push({ type: 'null', text: raw });
    } else if (/^[{}[\],:]$/.test(raw)) {
      tokens.push({ type: 'punct', text: raw });
    } else {
      tokens.push({ type: 'number', text: raw });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < prettyJson.length) {
    tokens.push({ type: 'plain', text: prettyJson.slice(lastIndex) });
  }
  return tokens;
}

const TOKEN_CLASSES: Record<JsonToken['type'], string> = {
  key: 'text-[#A3D9FF]',
  string: 'text-[#9EFF00]',
  number: 'text-[#00E5FF]',
  boolean: 'text-[#FFB800]',
  null: 'text-[#94A3B8]',
  punct: 'text-[#647464]',
  plain: 'text-zinc-200',
};

export function OutputRenderer({ content, status, fallbackTriggered }: OutputRendererProps) {
  const [viewMode, setViewMode] = useState<'pretty' | 'raw'>('pretty');
  const [copiedKind, setCopiedKind] = useState<'raw' | 'json' | null>(null);

  const parsedJson = useMemo(() => {
    const trimmed = content.trim();
    if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) {
      return null;
    }
    try {
      const obj: unknown = JSON.parse(trimmed);
      if (typeof obj === 'object' && obj !== null) {
        const pretty = JSON.stringify(obj, null, 2);
        return { pretty, tokens: tokenizeJson(pretty) };
      }
      return null;
    } catch {
      return null;
    }
  }, [content]);

  const copyText = async (text: string, kind: 'raw' | 'json') => {
    await navigator.clipboard.writeText(text);
    setCopiedKind(kind);
    window.setTimeout(() => setCopiedKind(null), 1500);
  };

  const cursorColor = fallbackTriggered ? 'bg-[#00E5FF]' : 'bg-[#9EFF00]';

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden rounded-[3px] border border-[#1E261E] bg-[#050705]">
      {/* Output Sub-Toolbar */}
      {content && (
        <div className="flex items-center justify-between border-b border-[#1A211A] bg-[#0A0D0A] px-2.5 py-1.5">
          <div className="flex items-center gap-2 font-mono text-[10px]">
            <span className="uppercase tracking-[0.14em] text-[#7A8A7A]">Response Stream</span>
            {parsedJson && (
              <div className="inline-flex rounded-[2px] border border-[#1E261E] bg-[#030403] p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('pretty')}
                  className={`inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 text-[10px] transition ${
                    viewMode === 'pretty'
                      ? 'bg-[#76B900]/20 text-[#9EFF00]'
                      : 'text-[#7A8A7A] hover:text-zinc-200'
                  }`}
                >
                  <Code2 className="h-2.5 w-2.5" />
                  JSON
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  className={`inline-flex items-center gap-1 rounded-[2px] px-1.5 py-0.5 text-[10px] transition ${
                    viewMode === 'raw'
                      ? 'bg-[#161B16] text-white'
                      : 'text-[#7A8A7A] hover:text-zinc-200'
                  }`}
                >
                  <FileText className="h-2.5 w-2.5" />
                  Raw
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {parsedJson && (
              <button
                type="button"
                onClick={() => void copyText(parsedJson.pretty, 'json')}
                className="inline-flex items-center gap-1 rounded-[2px] border border-[#1E261E] bg-[#101410] px-2 py-0.5 font-mono text-[10px] text-zinc-200 transition hover:border-[#76B900]/60 hover:text-[#9EFF00]"
              >
                {copiedKind === 'json' ? (
                  <>
                    <Check className="h-2.5 w-2.5 text-[#9EFF00]" />
                    Copied JSON
                  </>
                ) : (
                  <>
                    <Copy className="h-2.5 w-2.5 text-[#76B900]" />
                    Copy JSON
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => void copyText(content, 'raw')}
              className="inline-flex items-center gap-1 rounded-[2px] border border-[#1E261E] bg-[#101410] px-2 py-0.5 font-mono text-[10px] text-[#94A394] transition hover:border-[#2F3D2F] hover:text-white"
            >
              {copiedKind === 'raw' ? (
                <>
                  <Check className="h-2.5 w-2.5 text-[#9EFF00]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-2.5 w-2.5" />
                  Copy Raw
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Body */}
      <div className={`flex-1 overflow-y-auto ${!content && status === 'idle' ? 'hud-reticle-bg' : ''} p-3`}>
        {content ? (
          parsedJson && viewMode === 'pretty' ? (
            <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
              {parsedJson.tokens.map((tok, idx) => (
                <span key={idx} className={TOKEN_CLASSES[tok.type]}>
                  {tok.text}
                </span>
              ))}
              {status === 'streaming' && (
                <span className={`ml-0.5 inline-block h-3.5 w-1.5 animate-pulse align-middle ${cursorColor}`} />
              )}
            </pre>
          ) : (
            <pre className="font-mono text-xs leading-relaxed text-[#EBF2EB] whitespace-pre-wrap break-words">
              {content}
              {status === 'streaming' && (
                <span className={`ml-0.5 inline-block h-3.5 w-1.5 animate-pulse align-middle ${cursorColor}`} />
              )}
            </pre>
          )
        ) : status === 'streaming' ? (
          <div className="flex h-full min-h-[160px] items-center justify-center gap-2 font-mono text-xs text-[#9EFF00]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9EFF00]" />
            <span>AWAITING FIRST ANSWER TOKEN...</span>
          </div>
        ) : status === 'error' ? (
          <div className="flex h-full min-h-[160px] items-center justify-center font-mono text-xs text-[#7A8A7A]">
            STREAM TERMINATED BEFORE ANSWER EMISSION
          </div>
        ) : (
          /* Telemetry Reticle Ready State */
          <div className="relative flex h-full min-h-[168px] flex-col items-center justify-center">
            {/* Corner Reticle Brackets */}
            <span className="pointer-events-none absolute left-1 top-1 h-3 w-3 border-l border-t border-[#76B900]/45" />
            <span className="pointer-events-none absolute right-1 top-1 h-3 w-3 border-r border-t border-[#76B900]/45" />
            <span className="pointer-events-none absolute bottom-1 left-1 h-3 w-3 border-b border-l border-[#76B900]/45" />
            <span className="pointer-events-none absolute bottom-1 right-1 h-3 w-3 border-b border-r border-[#76B900]/45" />

            <div className="flex flex-col items-center gap-2 text-center">
              <div className="flex items-center gap-2 rounded-[2px] border border-[#1E261E] bg-[#0A0D0A]/90 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#7A8A7A]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#76B900]" />
                STANDBY // TELEMETRY ARMED
              </div>
              <p className="max-w-[300px] font-mono text-[11px] text-[#5B6B5B]">
                Dispatch prompt (<span className="text-[#889988]">Ctrl+Enter</span>) to capture SSE TTFT, phase timing, route trace, and token throughput.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
