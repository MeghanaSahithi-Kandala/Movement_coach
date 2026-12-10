import adaptationExamples from '../data/adaptationExamples.json';
import {
  AdaptionCoachingResponse,
  CoachingFeedbackResult,
} from '../types/coaching';
import { parseAndValidateCoachingResponse } from './coachingSchema';

export { parseAndValidateCoachingResponse };

interface AdaptationExampleItem {
  observations: string[];
  response: AdaptionCoachingResponse;
}

const EXAMPLES = adaptationExamples as AdaptationExampleItem[];

const DEFAULT_REVIEWED_FALLBACK: AdaptionCoachingResponse = {
  summary:
    'Your landing clip was reviewed using local movement checks without sending any video.',
  tip: 'Aim to land softly with knees lined up over your feet and pause briefly in balance.',
  exercise:
    'Practice slow, controlled bodyweight squats while keeping both knees tracking smoothly over your toes.',
};

function normalizeLabel(label: string): string {
  return label.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
}

/**
 * Returns a reviewed safe fallback coaching response matched against the
 * detected movement observation labels.
 */
export function getReviewedFallbackCoaching(
  observations: string[]
): AdaptionCoachingResponse {
  const clean = observations.map(normalizeLabel).filter(Boolean);
  if (clean.length === 0) {
    return DEFAULT_REVIEWED_FALLBACK;
  }

  const obsSet = new Set(clean);

  // 1. Exact match on observation set
  const exact = EXAMPLES.find(
    (item) =>
      item.observations.length === obsSet.size &&
      item.observations.every((tag) => obsSet.has(tag))
  );
  if (exact) {
    return exact.response;
  }

  // 2. Best overlap match (tie-break toward fewer unmatched tags)
  let bestMatch: AdaptationExampleItem | null = null;
  let bestScore = 0;

  for (const item of EXAMPLES) {
    const overlap = item.observations.filter((tag) => obsSet.has(tag)).length;
    if (overlap === 0) continue;
    const score = overlap * 10 - Math.abs(item.observations.length - obsSet.size);
    if (score > bestScore) {
      bestScore = score;
      bestMatch = item;
    }
  }

  return bestMatch?.response ?? DEFAULT_REVIEWED_FALLBACK;
}

/**
 * Sends ONLY detected movement observation labels (never video or frames)
 * to our trained Adaption model endpoint, requiring summary, tip, and exercise.
 * Falls back to a reviewed coaching message if the model call fails or returns invalid data.
 */
export async function requestAdaptionCoaching(
  observations: string[]
): Promise<CoachingFeedbackResult> {
  const cleanLabels = Array.from(
    new Set(observations.map(normalizeLabel).filter(Boolean))
  );

  if (cleanLabels.length === 0) {
    return {
      source: 'fallback',
      observationsSent: [],
      fallbackReason: 'No movement observation labels were detected.',
      response: DEFAULT_REVIEWED_FALLBACK,
    };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch('/api/coaching-feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Send observation labels only — never video, images, or raw coordinates
      body: JSON.stringify({ observations: cleanLabels }),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      modelName?: string;
      response?: unknown;
      error?: string;
    } | null;

    if (!res.ok || !data?.ok) {
      return {
        source: 'fallback',
        observationsSent: cleanLabels,
        fallbackReason:
          data?.error || `Trained model unavailable (HTTP ${res.status}).`,
        response: getReviewedFallbackCoaching(cleanLabels),
      };
    }

    const validated = parseAndValidateCoachingResponse(data.response);
    if (!validated) {
      return {
        source: 'fallback',
        observationsSent: cleanLabels,
        fallbackReason:
          'Model response was missing required summary, tip, or exercise fields.',
        response: getReviewedFallbackCoaching(cleanLabels),
      };
    }

    return {
      source: 'model',
      modelName: data.modelName,
      observationsSent: cleanLabels,
      response: validated,
    };
  } catch (err) {
    const reason =
      err instanceof Error && err.name === 'AbortError'
        ? 'Trained model request timed out.'
        : 'Could not reach the trained Adaption model endpoint.';

    return {
      source: 'fallback',
      observationsSent: cleanLabels,
      fallbackReason: reason,
      response: getReviewedFallbackCoaching(cleanLabels),
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
