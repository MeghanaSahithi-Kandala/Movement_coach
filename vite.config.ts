import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import dotenv from 'dotenv';
import fs from 'fs';
import type { IncomingMessage, ServerResponse } from 'http';
import path from 'path';
import {defineConfig, type Connect} from 'vite';
import {parseAndValidateCoachingResponse} from './src/utils/coachingSchema';

dotenv.config();

const DEFAULT_ADAPTION_MODEL =
  'adaption_qwen3_5_2b_movement_coaching_feedba_348223bc';
const ADAPTION_RESPONSES_URL =
  'https://api.prod.adaptionlabs.ai/api/v1/responses';

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function extractResponseText(payload: Record<string, unknown>): string {
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text;
  }
  if (Array.isArray(payload.output)) {
    for (const item of payload.output) {
      if (
        item &&
        typeof item === 'object' &&
        (item as {type?: unknown}).type === 'message' &&
        Array.isArray((item as {content?: unknown}).content)
      ) {
        for (const part of (item as {content: Array<{text?: unknown}>}).content) {
          if (typeof part?.text === 'string' && part.text.trim()) {
            return part.text;
          }
        }
      }
    }
    for (const item of payload.output) {
      if (item && typeof item === 'object' && Array.isArray((item as {content?: unknown}).content)) {
        for (const part of (item as {content: Array<{text?: unknown}>}).content) {
          if (typeof part?.text === 'string' && part.text.trim()) {
            return part.text;
          }
        }
      }
    }
  }
  if (Array.isArray(payload.choices)) {
    const first = payload.choices[0] as {message?: {content?: unknown}} | undefined;
    if (typeof first?.message?.content === 'string') {
      return first.message.content;
    }
  }
  return '';
}

function mountAdaptionCoachingRoute(middlewares: Connect.Server): void {
  middlewares.use(
    '/api/coaching-feedback',
    (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'POST') {
        if (req.method === 'GET') {
          sendJson(res, 405, {ok: false, error: 'Method not allowed. Use POST with observation labels.'});
          return;
        }
        next();
        return;
      }

      const chunks: Buffer[] = [];
      let byteLen = 0;
      req.on('data', (chunk: Buffer) => {
        byteLen += chunk.length;
        if (byteLen <= 16 * 1024) {
          chunks.push(chunk);
        }
      });

      req.on('end', async () => {
        if (byteLen > 16 * 1024) {
          sendJson(res, 413, {ok: false, error: 'Payload too large. Send observation labels only.'});
          return;
        }

        let body: {observations?: unknown};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          sendJson(res, 400, {ok: false, error: 'Invalid JSON request body.'});
          return;
        }

        const rawObs = Array.isArray(body.observations) ? body.observations : [];
        const observations = rawObs
          .filter((item): item is string => typeof item === 'string')
          .map((s) => s.trim())
          .filter((s) => /^[a-z0-9_]{1,64}$/i.test(s))
          .slice(0, 12);

        if (observations.length === 0) {
          sendJson(res, 400, {ok: false, error: 'No valid movement observation labels provided.'});
          return;
        }

        const apiKey = process.env.ADAPTION_API_KEY?.trim();
        const modelName = process.env.ADAPTION_MODEL?.trim() || DEFAULT_ADAPTION_MODEL;
        const rawGeminiKey = process.env.GEMINI_API_KEY?.trim() || '';
        const geminiApiKey =
          rawGeminiKey && rawGeminiKey !== 'MY_GEMINI_API_KEY' ? rawGeminiKey : '';

        const prompt = `Movement observations: ${observations.join(', ')}\nRespond ONLY with a valid JSON object containing non-empty string keys "summary", "tip", and "exercise". Do not diagnose injuries or include markdown.`;

        let adaptionError = '';

        // 1. Primary: Trained Adaption Labs model (observation labels only)
        if (apiKey) {
          try {
            const upstream = await fetch(ADAPTION_RESPONSES_URL, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify({
                model: modelName,
                input: prompt,
              }),
            });

            const upstreamJson = (await upstream.json().catch(() => null)) as Record<
              string,
              unknown
            > | null;

            if (upstream.ok && upstreamJson) {
              const rawText = extractResponseText(upstreamJson);
              const validated = parseAndValidateCoachingResponse(rawText);
              if (validated) {
                sendJson(res, 200, {
                  ok: true,
                  modelName,
                  response: validated,
                });
                return;
              }
              adaptionError =
                'Adaption response did not contain valid summary, tip, and exercise JSON.';
            } else {
              adaptionError =
                (upstreamJson?.error as {message?: string} | undefined)?.message ||
                (typeof upstreamJson?.detail === 'string' ? upstreamJson.detail : '') ||
                `Adaption API returned HTTP ${upstream.status}`;
            }
          } catch (err) {
            adaptionError =
              err instanceof Error ? err.message : 'Failed to reach Adaption API.';
          }
        } else {
          adaptionError = 'ADAPTION_API_KEY is not configured.';
        }

        // 2. Secondary: Gemini API fallback (observation labels only — never video or medical info)
        if (geminiApiKey) {
          try {
            const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(
              geminiApiKey
            )}`;
            const geminiRes = await fetch(geminiUrl, {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: `You are Movement Coach. Respond ONLY with valid JSON containing non-empty strings for keys "summary", "tip", and "exercise". Do not diagnose injuries or give medical advice.\n${prompt}`,
                      },
                    ],
                  },
                ],
                generationConfig: {
                  responseMimeType: 'application/json',
                },
              }),
            });
            const geminiJson = (await geminiRes.json().catch(() => null)) as {
              candidates?: Array<{content?: {parts?: Array<{text?: string}>}}>;
              error?: {message?: string};
            } | null;

            const geminiText =
              geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
            const validated = parseAndValidateCoachingResponse(geminiText);
            if (geminiRes.ok && validated) {
              sendJson(res, 200, {
                ok: true,
                modelName: 'gemini-flash-lite-latest',
                response: validated,
              });
              return;
            }
            const gErr = geminiJson?.error?.message || `Gemini HTTP ${geminiRes.status}`;
            sendJson(res, 200, {
              ok: false,
              error: `${adaptionError} Gemini fallback failed (${gErr}); using reviewed fallback coaching.`,
            });
            return;
          } catch (err) {
            const gErr = err instanceof Error ? err.message : 'Failed to reach Gemini API.';
            sendJson(res, 200, {
              ok: false,
              error: `${adaptionError} Gemini fallback failed (${gErr}); using reviewed fallback coaching.`,
            });
            return;
          }
        }

        sendJson(res, 200, {
          ok: false,
          error: `${adaptionError} GEMINI_API_KEY is not configured; using reviewed fallback coaching.`,
        });
      });
    }
  );
}

function parsePhysioPlan(raw: string): {
  summary: string;
  safetyWarning: string;
  redFlagsToStop: string[];
  dailyRoutine: Array<{ day: string; focus: string; exercise: string; repsOrDuration: string; reminder: string }>;
  dailyReminders: string[];
  weeklyMilestone: string;
} | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  try {
    const obj = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
    const safetyWarning =
      typeof obj.safetyWarning === 'string'
        ? obj.safetyWarning.trim()
        : 'Educational draft only — confirm this routine with your doctor or physiotherapist before starting.';
    const weeklyMilestone =
      typeof obj.weeklyMilestone === 'string'
        ? obj.weeklyMilestone.trim()
        : 'Complete gentle, pain-free sessions consistently and review progress with your clinician.';
    const redFlagsToStop = Array.isArray(obj.redFlagsToStop)
      ? obj.redFlagsToStop.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 6)
      : ['Sharp or worsening pain', 'Numbness or tingling', 'Noticeable swelling'];
    const dailyReminders = Array.isArray(obj.dailyReminders)
      ? obj.dailyReminders.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 6)
      : [];
    const dailyRoutine = Array.isArray(obj.dailyRoutine)
      ? obj.dailyRoutine
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, 7)
          .map((item, idx) => ({
            day: typeof item.day === 'string' && item.day.trim() ? item.day.trim() : `Day ${idx + 1}`,
            focus: typeof item.focus === 'string' && item.focus.trim() ? item.focus.trim() : 'Gentle mobility',
            exercise: typeof item.exercise === 'string' && item.exercise.trim() ? item.exercise.trim() : 'Pain-free movement check',
            repsOrDuration:
              typeof item.repsOrDuration === 'string' && item.repsOrDuration.trim()
                ? item.repsOrDuration.trim()
                : '5 minutes easy',
            reminder:
              typeof item.reminder === 'string' && item.reminder.trim()
                ? item.reminder.trim()
                : 'Stop immediately if discomfort increases.',
          }))
      : [];

    if (!summary || dailyRoutine.length === 0) return null;
    return {
      summary,
      safetyWarning,
      redFlagsToStop,
      dailyRoutine,
      dailyReminders,
      weeklyMilestone,
    };
  } catch {
    return null;
  }
}

function mountPhysioPlanRoute(middlewares: Connect.Server): void {
  middlewares.use(
    '/api/physio-plan',
    (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'POST') {
        if (req.method === 'GET') {
          sendJson(res, 405, {ok: false, error: 'Method not allowed. Use POST.'});
          return;
        }
        next();
        return;
      }

      const chunks: Buffer[] = [];
      let byteLen = 0;
      req.on('data', (chunk: Buffer) => {
        byteLen += chunk.length;
        if (byteLen <= 8 * 1024) chunks.push(chunk);
      });

      req.on('end', async () => {
        if (byteLen > 8 * 1024) {
          sendJson(res, 413, {ok: false, error: 'Description too long. Please keep under 2000 characters.'});
          return;
        }

        let body: {problemDescription?: unknown};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          sendJson(res, 400, {ok: false, error: 'Invalid JSON request body.'});
          return;
        }

        const desc = typeof body.problemDescription === 'string' ? body.problemDescription.trim() : '';
        if (desc.length < 8) {
          sendJson(res, 400, {ok: false, error: 'Please describe your physiotherapy issue in at least a few words.'});
          return;
        }

        const prompt = `A user described this physiotherapy/movement concern (anonymous, no personal identifiers):
"${desc.slice(0, 1200)}"

Respond ONLY with valid JSON (no markdown) with these exact keys:
{
  "summary": "2-sentence supportive, non-diagnostic summary of what to focus on gently.",
  "safetyWarning": "Clear reminder that this is an educational draft to confirm with a doctor or physiotherapist before starting.",
  "redFlagsToStop": ["3-4 symptoms that mean stop immediately and seek medical assessment"],
  "dailyRoutine": [
    { "day": "Day 1", "focus": "...", "exercise": "Safe gentle conservative exercise name", "repsOrDuration": "...", "reminder": "Short coaching/safety reminder" }
  ],
  "dailyReminders": ["3 concise daily reminders (posture, pacing, hydration/rest, pain check)"],
  "weeklyMilestone": "1 realistic, non-medical weekly consistency goal."
}
Rules:
- Provide exactly 7 entries in dailyRoutine (Day 1 through Day 7) including rest/recovery days.
- NEVER diagnose conditions, prescribe medication, declare fractures healed, or tell the user to exercise through pain.
- Keep exercises gentle, conservative, and avoid loading any body part mentioned as injured/painful/recovering.`;

        const apiKey = process.env.ADAPTION_API_KEY?.trim();
        const modelName = process.env.ADAPTION_MODEL?.trim() || DEFAULT_ADAPTION_MODEL;
        const rawGeminiKey = process.env.GEMINI_API_KEY?.trim() || '';
        const geminiApiKey =
          rawGeminiKey && rawGeminiKey !== 'MY_GEMINI_API_KEY' ? rawGeminiKey : '';

        // 1. Primary: Adaption Labs
        if (apiKey) {
          try {
            const upstream = await fetch(ADAPTION_RESPONSES_URL, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify({ model: modelName, input: prompt }),
            });
            const upstreamJson = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
            if (upstream.ok && upstreamJson) {
              const parsed = parsePhysioPlan(extractResponseText(upstreamJson));
              if (parsed) {
                sendJson(res, 200, { ok: true, modelName, plan: parsed });
                return;
              }
            }
          } catch {
            // Fall through to Gemini
          }
        }

        // 2. Secondary: Gemini
        if (geminiApiKey) {
          try {
            const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${encodeURIComponent(
              geminiApiKey
            )}`;
            const geminiRes = await fetch(geminiUrl, {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: 'application/json' },
              }),
            });
            const geminiJson = (await geminiRes.json().catch(() => null)) as {
              candidates?: Array<{content?: {parts?: Array<{text?: string}>}}>;
            } | null;
            const text = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
            const parsed = parsePhysioPlan(text);
            if (geminiRes.ok && parsed) {
              sendJson(res, 200, { ok: true, modelName: 'gemini-flash-lite-latest', plan: parsed });
              return;
            }
          } catch {
            // Fall through to safe error response
          }
        }

        sendJson(res, 200, {
          ok: false,
          error: 'Could not generate an AI physiotherapy plan right now. Please try again shortly or consult your physiotherapist directly.',
        });
      });
    }
  );
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'adaption-coaching-api',
        configureServer(server): void {
          mountAdaptionCoachingRoute(server.middlewares);
          mountPhysioPlanRoute(server.middlewares);
        },
        configurePreviewServer(server): void {
          mountAdaptionCoachingRoute(server.middlewares);
          mountPhysioPlanRoute(server.middlewares);
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
