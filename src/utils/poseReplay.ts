import { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { CompactPoseFrame } from '../types/coaching';
import type { RecordedPoseFrame } from './poseLandmarker';

const MAX_REPLAY_FRAMES = 48;

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Downsamples real MediaPipe pose frames into compact [x, y, visibility] tuples
 * (~10-18 KB total, strictly landmark coordinates — never video or images) so
 * saved sessions replay the user's ACTUAL extracted skeleton instead of mock data.
 */
export function downsamplePoseFramesForReplay(
  frames: RecordedPoseFrame[]
): CompactPoseFrame[] {
  const valid = frames.filter((f) => f.landmarks && f.landmarks.length >= 29);
  if (valid.length === 0) return [];

  const step = Math.max(1, valid.length / MAX_REPLAY_FRAMES);
  const out: CompactPoseFrame[] = [];

  for (let idx = 0; idx < valid.length && out.length < MAX_REPLAY_FRAMES; idx += step) {
    const f = valid[Math.floor(idx)];
    if (!f.landmarks) continue;
    out.push({
      t: Number(f.timeSec.toFixed(2)),
      // Flat [x0, y0, v0, ...] array because Firestore rejects nested arrays
      pts: f.landmarks.slice(0, 33).flatMap((lm) => [
        round3(lm.x),
        round3(lm.y),
        round3(lm.visibility ?? 1),
      ]),
    });
  }

  return out;
}

/**
 * Smoothly interpolates between surrounding MediaPipe keyframes so saved
 * skeleton replay renders at a silky 60 FPS even in 0.25× / 0.5× slow motion.
 */
export function interpolatePoseFrames(
  frames: CompactPoseFrame[],
  timeSec: number
): CompactPoseFrame {
  if (frames.length === 1 || timeSec <= frames[0].t) {
    return frames[0];
  }
  const last = frames[frames.length - 1];
  if (timeSec >= last.t) {
    return last;
  }

  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= timeSec) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = frames[lo];
  const b = frames[hi];
  const span = b.t - a.t;
  if (span <= 0.0001 || a.pts.length !== b.pts.length) {
    return a;
  }

  const alpha = Math.max(0, Math.min(1, (timeSec - a.t) / span));
  const out = new Array<number>(a.pts.length);
  for (let i = 0; i < a.pts.length; i += 3) {
    const va = a.pts[i + 2];
    const vb = b.pts[i + 2];
    out[i] = a.pts[i] + (b.pts[i] - a.pts[i]) * alpha;
    out[i + 1] = a.pts[i + 1] + (b.pts[i + 1] - a.pts[i + 1]) * alpha;
    out[i + 2] = Math.min(va, vb);
  }

  return { t: timeSec, pts: out };
}

/**
 * Draws the user's REAL extracted MediaPipe pose skeleton onto a 2D canvas.
 */
export function drawRecordedPoseFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: CompactPoseFrame,
  options: { showGuides?: boolean; color?: string; label?: string } = {}
): void {
  const { showGuides = true, color = '#4ADE80' } = options;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0E1114';
  ctx.fillRect(0, 0, width, height);

  if (showGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    for (const frac of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(0, height * frac);
      ctx.lineTo(width, height * frac);
      ctx.stroke();
    }
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(232,74,39,0.5)';
    ctx.beginPath();
    ctx.moveTo(width * 0.5, height * 0.05);
    ctx.lineTo(width * 0.5, height * 0.95);
    ctx.stroke();
    ctx.restore();
  }

  // Fit pose cleanly inside viewport with padding
  const rawPts = frame.pts;
  const pointCount = Math.floor(rawPts.length / 3);
  const padX = width * 0.08;
  const padY = height * 0.08;
  const drawW = width - padX * 2;
  const drawH = height - padY * 2;

  const toX = (nx: number) => padX + nx * drawW;
  const toY = (ny: number) => padY + ny * drawH;
  const getPt = (idx: number): [number, number, number] | null => {
    const base = idx * 3;
    if (base + 2 >= rawPts.length) return null;
    return [rawPts[base], rawPts[base + 1], rawPts[base + 2]];
  };

  // Draw connectors
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2.5, width * 0.008);
  ctx.lineCap = 'round';
  for (const conn of PoseLandmarker.POSE_CONNECTIONS) {
    const a = getPt(conn.start);
    const b = getPt(conn.end);
    if (!a || !b) continue;
    if (a[2] < 0.35 || b[2] < 0.35) continue;
    ctx.beginPath();
    ctx.moveTo(toX(a[0]), toY(a[1]));
    ctx.lineTo(toX(b[0]), toY(b[1]));
    ctx.stroke();
  }
  ctx.restore();

  // Draw joint dots
  const radius = Math.max(3.5, width * 0.011);
  for (let i = 0; i < pointCount; i++) {
    const pt = getPt(i);
    if (!pt || pt[2] < 0.35) continue;
    ctx.beginPath();
    ctx.arc(toX(pt[0]), toY(pt[1]), radius, 0, Math.PI * 2);
    ctx.fillStyle = '#E84A27';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
  }
}

/**
 * Generates specific, actionable warnings and corrective steps from actual
 * MediaPipe pose analysis observations (non-medical coaching guidance only).
 */
export interface FormWarningItem {
  severity: 'warning' | 'info' | 'good';
  title: string;
  fix: string;
}

export function buildFormWarningsAndFixes(
  analysis: {
    hasLowerBodyData?: boolean;
    avgConfidencePercent?: number;
    kneeBendCheck?: { status: string; explanation: string };
    inwardKneeCheck?: { status: string; explanation: string };
    observationLabels?: string[];
  } | undefined,
  movementId: string,
  detectedMovementStatus?: string
): FormWarningItem[] {
  const items: FormWarningItem[] = [];

  if (!analysis || !analysis.hasLowerBodyData) {
    items.push({
      severity: 'warning',
      title: 'Insufficient clear lower-body tracking',
      fix: 'Place the camera 2.5–3 m away in bright lighting so head-to-ankles stay inside the frame, then re-record.',
    });
    return items;
  }

  if ((analysis.avgConfidencePercent ?? 0) < 75) {
    items.push({
      severity: 'warning',
      title: `Moderate camera tracking confidence (${analysis.avgConfidencePercent ?? 0}%)`,
      fix: 'Face a light source (avoid strong backlighting), steady the phone on a flat surface, and wear contrasting clothing.',
    });
  }

  const labels = analysis.observationLabels ?? [];

  if (
    labels.includes('both_knees_moved_inward') ||
    labels.includes('left_knee_moved_inward') ||
    labels.includes('right_knee_moved_inward')
  ) {
    const side = labels.includes('left_knee_moved_inward')
      ? 'left knee'
      : labels.includes('right_knee_moved_inward')
      ? 'right knee'
      : 'both knees';
    items.push({
      severity: 'warning',
      title: `Inward knee movement observed (${side})`,
      fix: 'Keep a clear window of space between your knees and guide them in line with your second and third toes. Practice slow tempo bodyweight squats or mini-squats.',
    });
  }

  if (labels.includes('minimal_knee_bend') && (movementId === 'jump_landing' || movementId === 'squat')) {
    items.push({
      severity: 'warning',
      title: 'Minimal knee bend observed',
      fix: 'Allow hips and knees to bend softly together to absorb motion smoothly instead of stopping stiffly.',
    });
  }

  if (labels.includes('asymmetric_knee_bend') && movementId !== 'lunge') {
    items.push({
      severity: 'warning',
      title: 'Uneven left-right knee bend observed',
      fix: 'Distribute weight evenly across both midfeet and film from a front view to check whether one side is bending less.',
    });
  }

  if (detectedMovementStatus?.toLowerCase().includes('horizontal')) {
    items.push({
      severity: 'info',
      title: 'Horizontal / floor movement detected',
      fix: 'For push-ups or planks, keep your body in one straight line from head to heels, lower with elbows controlled (~45° from ribs), and stop if wrist or shoulder pain appears.',
    });
  }

  if (items.length === 0) {
    items.push({
      severity: 'good',
      title: 'No major alignment warnings detected in clear frames',
      fix: 'Keep practicing smooth, controlled reps with steady camera framing and stop immediately if anything causes pain.',
    });
  }

  return items;
}
