import type { AdaptionCoachingResponse } from '../types/coaching';

/**
 * Validates that a model output contains non-empty `summary`, `tip`, and `exercise` fields.
 */
export function parseAndValidateCoachingResponse(
  raw: unknown
): AdaptionCoachingResponse | null {
  let candidate: unknown = raw;

  if (typeof raw === 'string') {
    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const jsonStart = cleaned.indexOf('{');
    const jsonEnd = cleaned.lastIndexOf('}');
    if (jsonStart === -1 || jsonEnd <= jsonStart) {
      return null;
    }
    try {
      candidate = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1));
    } catch {
      return null;
    }
  }

  if (!candidate || typeof candidate !== 'object') {
    return null;
  }

  const record = candidate as Record<string, unknown>;
  const summary = typeof record.summary === 'string' ? record.summary.trim() : '';
  const tip = typeof record.tip === 'string' ? record.tip.trim() : '';
  const exercise = typeof record.exercise === 'string' ? record.exercise.trim() : '';

  if (!summary || !tip || !exercise) {
    return null;
  }

  return { summary, tip, exercise };
}
