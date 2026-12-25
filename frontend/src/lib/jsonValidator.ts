import type { JsonValidationResult } from '../types';

export function validateStrictJson(raw: string): JsonValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      valid: false,
      reason: 'Empty response output.',
    };
  }

  if (trimmed.startsWith('```') || trimmed.includes('```json')) {
    return {
      valid: false,
      reason: 'Wrapped in markdown code fences instead of strict raw JSON.',
    };
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed !== 'object' || parsed === null) {
      return {
        valid: false,
        reason: 'Parsed JSON is a primitive; expected a JSON object or array.',
      };
    }
    const formatted = JSON.stringify(parsed, null, 2);
    return {
      valid: true,
      formattedPreview: formatted.slice(0, 600),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON syntax';
    return {
      valid: false,
      reason: message,
    };
  }
}
