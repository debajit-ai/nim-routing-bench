import type { CuratedModel, PresetPrompt, SecondaryTemplate } from '../types';

export const CURATED_MODELS: CuratedModel[] = [
  {
    id: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    label: 'Nemotron 3.5 Lightning 30B',
    shortName: 'Lightning 30B',
    role: 'Fast Agentic / Routing',
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    label: 'Nemotron 3.5 Super VL 120B',
    shortName: 'Super VL 120B',
    role: 'MoE Reasoning & Coding',
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b',
    label: 'Nemotron 3 Ultra 550B',
    shortName: 'Ultra 550B',
    role: 'Frontier Deep Reasoning',
  },
];

export const SECONDARY_TEMPLATES: SecondaryTemplate[] = [
  {
    id: 'groq',
    name: 'Groq',
    base_url: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    placeholderKey: 'gsk_...',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    base_url: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct',
    placeholderKey: 'sk-or-v1-...',
  },
  {
    id: 'custom',
    name: 'Custom',
    base_url: '',
    defaultModel: '',
    placeholderKey: 'sk-...',
  },
];

export const PRESET_PROMPTS: PresetPrompt[] = [
  {
    id: 'json-tool-call',
    title: 'Strict JSON Tool-Call Extraction',
    shortTag: 'JSON PASS/FAIL',
    description: 'Extracts structured tool calls and auto-validates strict JSON parsing.',
    systemPrompt:
      'You are a deterministic tool-call router. Output ONLY raw, valid JSON with zero markdown fences, zero backticks, and zero commentary before or after the JSON object.',
    userPrompt: `Extract the exact tool invocations needed from the following incident message and return ONLY a valid JSON object matching this schema:
{
  "priority": "P0" | "P1" | "P2",
  "summary": string,
  "tool_calls": [
    {
      "name": string,
      "arguments": object,
      "depends_on": string[]
    }
  ],
  "requires_human_approval": boolean
}

Incident message:
"EU-West checkout API started returning 429 and 503 spikes at 14:22 UTC after deploying release v4.18.2. Pull the last 15 minutes of error logs for service checkout-api, check current pod replicas in cluster eu-west-prod, and prepare a rollback to v4.18.1 (do NOT execute rollback until on-call SRE approves). Post a concise status update to Slack channel #inc-checkout."`,
    validateJson: true,
  },
  {
    id: 'agent-plan',
    title: 'Multi-Step Agent Execution Plan',
    shortTag: 'AGENT PLAN',
    description: 'Tests structured multi-step decomposition, tool routing, and fallback design.',
    systemPrompt:
      'You are a principal distributed-systems architect. Produce a crisp, practical, engineering-ready execution plan with numbered steps and explicit failure handling.',
    userPrompt: `Design a 6-step autonomous agent execution plan for a nightly CI flake-triage bot that:
1. Detects tests failing intermittently across the last 20 main-branch runs
2. Reproduces the suspected flake in an isolated container with fixed seeds
3. Classifies root cause (timing/race, shared state, external API rate limit, or real regression)
4. Routes fast classification to a 30B model and deep patch generation to a 120B+/550B model
5. Handles HTTP 429 rate limits with automatic fallback to a secondary OpenAI-compatible provider
6. Opens a draft PR with minimal diff and verification telemetry

Include a compact routing policy table showing: Task, Model Tier, Timeout, Retry/Fallback Rule, and Success Criteria.`,
    validateJson: false,
  },
  {
    id: 'code-refactor',
    title: 'TypeScript/Python Code Refactor',
    shortTag: 'CODE REFACTOR',
    description: 'Evaluates idiomatic async concurrency, retry/backoff, and error hygiene.',
    systemPrompt:
      'You are a senior TypeScript and Python engineer. Respond with concise, production-quality refactored code and a brief bullet list of key improvements.',
    userPrompt: `Refactor the following brittle TypeScript fetch helper so it is strictly typed, supports AbortSignal cancellation, tracks TTFT / total latency telemetry, safely parses HTTP 429 Retry-After headers, and triggers a single fallback call to a secondary OpenAI-compatible URL without ever logging API keys:

\`\`\`ts
export async function callLLM(url: any, key: any, body: any, backupUrl: any, backupKey: any) {
  console.log("Calling", url, "with key", key);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (res.status === 429) {
    const res2 = await fetch(backupUrl, {
      method: "POST",
      headers: { "Authorization": "Bearer " + backupKey, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    return res2.json();
  }
  return res.json();
}
\`\`\`

Also include a 10-line Python equivalent signature using \`httpx.AsyncClient\`.`,
    validateJson: false,
  },
];
