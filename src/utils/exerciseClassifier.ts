import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { ExerciseDetectionResult, MovementId } from '../types/coaching';

export interface ExerciseFeatureFrame {
  timeSec: number;
  confidencePercent: number;
  leftKneeFlexDeg: number;
  rightKneeFlexDeg: number;
  avgKneeFlexDeg: number;
  leftHipFlexDeg: number;
  rightHipFlexDeg: number;
  hipY: number;
  ankleY: number;
  kneeFlexDiffDeg: number;
  hipFlexDiffDeg: number;
  leftAnkleY: number;
  rightAnkleY: number;
  ankleHeightDiff: number;
  ankleXDiff: number;
  torsoLeanDeg: number;
  shoulderHipSymmetry: number;
}

const MOVEMENT_NAMES: Record<MovementId, string> = {
  squat: 'Squat',
  jump_landing: 'Jump Landing',
  lunge: 'Lunge',
  running: 'Running',
  general: 'General Movement',
};

const REQUIRED_LANDMARKS = [11, 12, 23, 24, 25, 26, 27, 28] as const;

function angleDeg(
  a: NormalizedLandmark,
  vertex: NormalizedLandmark,
  b: NormalizedLandmark
): number {
  const v1x = a.x - vertex.x;
  const v1y = a.y - vertex.y;
  const v2x = b.x - vertex.x;
  const v2y = b.y - vertex.y;
  const dot = v1x * v2x + v1y * v2y;
  const mag1 = Math.hypot(v1x, v1y) || 1;
  const mag2 = Math.hypot(v2x, v2y) || 1;
  const cos = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Extracts normalized biomechanical features from MediaPipe's 33 pose landmarks
 * for a single frame (processed strictly in the browser).
 */
export function extractExerciseFeatures(
  landmarks: NormalizedLandmark[] | null | undefined,
  timeSec: number,
  confidencePercent: number
): ExerciseFeatureFrame | null {
  if (!landmarks || landmarks.length < 29 || confidencePercent < 55) {
    return null;
  }

  const allVisible = REQUIRED_LANDMARKS.every(
    (idx) => landmarks[idx] && (landmarks[idx].visibility ?? 0) >= 0.45
  );
  if (!allVisible) {
    return null;
  }

  const lShoulder = landmarks[11];
  const rShoulder = landmarks[12];
  const lHip = landmarks[23];
  const rHip = landmarks[24];
  const lKnee = landmarks[25];
  const rKnee = landmarks[26];
  const lAnkle = landmarks[27];
  const rAnkle = landmarks[28];

  const leftKneeFlexDeg = Math.max(0, 180 - angleDeg(lHip, lKnee, lAnkle));
  const rightKneeFlexDeg = Math.max(0, 180 - angleDeg(rHip, rKnee, rAnkle));
  const leftHipFlexDeg = Math.max(0, 180 - angleDeg(lShoulder, lHip, lKnee));
  const rightHipFlexDeg = Math.max(0, 180 - angleDeg(rShoulder, rHip, rKnee));

  const midShoulderX = (lShoulder.x + rShoulder.x) / 2;
  const midShoulderY = (lShoulder.y + rShoulder.y) / 2;
  const midHipX = (lHip.x + rHip.x) / 2;
  const midHipY = (lHip.y + rHip.y) / 2;
  const ankleY = (lAnkle.y + rAnkle.y) / 2;

  const torsoDx = Math.abs(midShoulderX - midHipX);
  const torsoDy = Math.max(0.01, Math.abs(midHipY - midShoulderY));
  const torsoLeanDeg = (Math.atan2(torsoDx, torsoDy) * 180) / Math.PI;

  const shoulderHipSymmetry = Math.max(
    0,
    1 - (Math.abs(lShoulder.y - rShoulder.y) + Math.abs(lHip.y - rHip.y)) * 4
  );

  return {
    timeSec,
    confidencePercent,
    leftKneeFlexDeg,
    rightKneeFlexDeg,
    avgKneeFlexDeg: (leftKneeFlexDeg + rightKneeFlexDeg) / 2,
    leftHipFlexDeg,
    rightHipFlexDeg,
    hipY: midHipY,
    ankleY,
    kneeFlexDiffDeg: Math.abs(leftKneeFlexDeg - rightKneeFlexDeg),
    hipFlexDiffDeg: Math.abs(leftHipFlexDeg - rightHipFlexDeg),
    leftAnkleY: lAnkle.y,
    rightAnkleY: rAnkle.y,
    ankleHeightDiff: Math.abs(lAnkle.y - rAnkle.y),
    ankleXDiff: Math.abs(lAnkle.x - rAnkle.x),
    torsoLeanDeg,
    shoulderHipSymmetry,
  };
}

function countPeaks(values: number[], highThreshold: number, lowThreshold: number): number {
  let count = 0;
  let inHigh = false;
  for (const v of values) {
    if (!inHigh && v >= highThreshold) {
      inHigh = true;
    } else if (inHigh && v <= lowThreshold) {
      inHigh = false;
      count += 1;
    }
  }
  return count;
}

function countSignFlips(values: number[], deadzone: number): number {
  let flips = 0;
  let prevSign = 0;
  for (const v of values) {
    const sign = v > deadzone ? 1 : v < -deadzone ? -1 : 0;
    if (sign !== 0 && prevSign !== 0 && sign !== prevSign) {
      flips += 1;
    }
    if (sign !== 0) {
      prevSign = sign;
    }
  }
  return flips;
}

/**
 * Classifies a sequence of consecutive pose feature frames into one of the
 * 5 supported Strideform movements using temporal, rule-based heuristics.
 */
export function classifyExerciseWindow(
  frames: ExerciseFeatureFrame[]
): ExerciseDetectionResult {
  const n = frames.length;
  if (n < 6) {
    return {
      movementId: 'general',
      exerciseName: MOVEMENT_NAMES.general,
      confidencePercent: 0,
      status: 'unclear',
      movementStatus: 'Collecting frames…',
      message: 'Keep moving inside the frame so we can identify your exercise.',
      framesEvaluated: n,
    };
  }

  const hipYs = frames.map((f) => f.hipY);
  const ankleYs = frames.map((f) => f.ankleY);
  const avgKnees = frames.map((f) => f.avgKneeFlexDeg);
  const ankleYDiffSigned = frames.map((f) => f.leftAnkleY - f.rightAnkleY);

  const avgTorsoLeanDeg =
    frames.reduce((s, f) => s + f.torsoLeanDeg, 0) / n;
  const avgHipAboveAnkle =
    frames.reduce((s, f) => s + (f.ankleY - f.hipY), 0) / n;

  // Hard posture gate: horizontal / floor exercises (e.g., push-ups, planks, mountain climbers)
  // must NEVER be misclassified as upright standing exercises like Jump Landing.
  if (avgTorsoLeanDeg >= 48 || avgHipAboveAnkle < 0.08) {
    return {
      movementId: 'general',
      exerciseName: MOVEMENT_NAMES.general,
      confidencePercent: Math.min(90, Math.round(65 + Math.max(0, avgTorsoLeanDeg - 48) * 0.6)),
      status: 'unclear',
      movementStatus: 'Horizontal / floor exercise detected (e.g., push-up or plank)',
      message:
        'Detected a floor/horizontal body position (not an upright jump, squat, lunge, or run). Recorded under General Movement.',
      framesEvaluated: n,
    };
  }

  const hipRangeY = Math.max(...hipYs) - Math.min(...hipYs);
  const ankleRangeY = Math.max(...ankleYs) - Math.min(...ankleYs);
  const maxKneeFlex = Math.max(...avgKnees);
  const avgKneeFlexDiff =
    frames.reduce((s, f) => s + f.kneeFlexDiffDeg, 0) / n;
  const avgHipFlexDiff =
    frames.reduce((s, f) => s + f.hipFlexDiffDeg, 0) / n;
  const avgAnkleXDiff =
    frames.reduce((s, f) => s + f.ankleXDiff, 0) / n;
  const avgAnkleYDiff =
    frames.reduce((s, f) => s + f.ankleHeightDiff, 0) / n;

  const legAlternations = countSignFlips(ankleYDiffSigned, 0.022);
  const squatReps = countPeaks(avgKnees, 45, 22);
  const symmetricFramesRatio =
    frames.filter((f) => f.kneeFlexDiffDeg < 22 && f.hipFlexDiffDeg < 22).length / n;
  const asymmetricFramesRatio =
    frames.filter((f) => f.kneeFlexDiffDeg >= 20 || f.ankleXDiff >= 0.14).length / n;

  // Score each exercise on [0, 100]
  const scores: Record<MovementId, number> = {
    jump_landing: 0,
    running: 0,
    squat: 0,
    lunge: 0,
    general: 35,
  };

  // 1. Jump Landing: requires upright posture + clear vertical ankle lift + hip vertical range
  if (
    avgTorsoLeanDeg < 38 &&
    avgHipAboveAnkle >= 0.12 &&
    ankleRangeY >= 0.06 &&
    hipRangeY >= 0.06
  ) {
    scores.jump_landing = 55;
    if (ankleRangeY >= 0.09) scores.jump_landing += 18;
    if (maxKneeFlex >= 25) scores.jump_landing += 12;
    if (symmetricFramesRatio >= 0.55) scores.jump_landing += 10;
    // Penalize sustained alternating leg pattern (which looks more like running)
    if (legAlternations >= 4) scores.jump_landing -= 20;
  }

  // 2. Running: rapid alternating ankle height changes + cyclic leg lift
  if (legAlternations >= 3) {
    scores.running = 50 + Math.min(35, legAlternations * 6);
    if (avgAnkleYDiff >= 0.02) scores.running += 10;
  }

  // 3. Squat: symmetric bilateral knee + hip flexion with vertical hip drop & minimal ankle lift
  if (maxKneeFlex >= 38 && hipRangeY >= 0.035 && ankleRangeY < 0.06) {
    scores.squat = 48;
    if (maxKneeFlex >= 60) scores.squat += 16;
    if (symmetricFramesRatio >= 0.65) scores.squat += 18;
    if (hipRangeY >= 0.065) scores.squat += 10;
    if (avgKneeFlexDiff < 16) scores.squat += 6;
  }

  // 4. Lunge: sustained asymmetric leg split and asymmetric knee/hip bend
  if (asymmetricFramesRatio >= 0.45 && (avgAnkleXDiff >= 0.12 || avgKneeFlexDiff >= 18 || avgHipFlexDiff >= 16)) {
    scores.lunge = 45;
    if (asymmetricFramesRatio >= 0.65) scores.lunge += 18;
    if (avgAnkleXDiff >= 0.16) scores.lunge += 14;
    if (maxKneeFlex >= 35) scores.lunge += 12;
    if (legAlternations < 3) scores.lunge += 6;
  }

  const ordered: Array<[MovementId, number]> = (
    ['jump_landing', 'running', 'squat', 'lunge'] as MovementId[]
  )
    .map((id): [MovementId, number] => [id, Math.max(0, Math.min(98, Math.round(scores[id])))])
    .sort((a, b) => b[1] - a[1]);

  const [bestId, bestScore] = ordered[0];
  const confidenceThreshold = 60;

  if (bestScore < confidenceThreshold) {
    return {
      movementId: 'general',
      exerciseName: MOVEMENT_NAMES.general,
      confidencePercent: Math.max(30, bestScore),
      status: 'unclear',
      movementStatus: 'Unclear pattern — showing General Movement',
      message:
        'Could not confidently match Squat, Lunge, Jump Landing, or Running yet. Continue moving or select your exercise manually.',
      framesEvaluated: n,
    };
  }

  const statusLabels: Record<MovementId, string> = {
    squat: 'Symmetric knee & hip bend',
    lunge: 'Asymmetric split-leg pattern',
    jump_landing: 'Takeoff & landing phase detected',
    running: 'Alternating leg stride detected',
    general: 'General full-body movement',
  };

  const estimatedReps =
    bestId === 'squat'
      ? squatReps
      : bestId === 'jump_landing'
      ? Math.max(1, countPeaks(ankleYs.map((y) => -y), -Math.min(...ankleYs) - 0.02, -Math.max(...ankleYs) + 0.02))
      : undefined;

  return {
    movementId: bestId,
    exerciseName: MOVEMENT_NAMES[bestId],
    confidencePercent: bestScore,
    status: 'detected',
    movementStatus: statusLabels[bestId],
    message: `Detected ${MOVEMENT_NAMES[bestId]} across ${n} frames.`,
    framesEvaluated: n,
    estimatedReps: estimatedReps && estimatedReps > 0 ? estimatedReps : undefined,
  };
}

/**
 * Stabilizes live exercise detection predictions across consecutive windows
 * to prevent flickering labels.
 */
export class ExerciseDetectionStabilizer {
  private frames: ExerciseFeatureFrame[] = [];
  private recentPredictions: MovementId[] = [];
  private stableResult: ExerciseDetectionResult = {
    movementId: 'general',
    exerciseName: MOVEMENT_NAMES.general,
    confidencePercent: 0,
    status: 'unclear',
    movementStatus: 'Waiting for clear movement…',
    message: 'Step into full view and begin exercising.',
    framesEvaluated: 0,
  };

  private readonly maxFrames = 60;
  private readonly historySize = 5;

  reset(): void {
    this.frames = [];
    this.recentPredictions = [];
    this.stableResult = {
      movementId: 'general',
      exerciseName: MOVEMENT_NAMES.general,
      confidencePercent: 0,
      status: 'unclear',
      movementStatus: 'Waiting for clear movement…',
      message: 'Step into full view and begin exercising.',
      framesEvaluated: 0,
    };
  }

  pushFrame(
    landmarks: NormalizedLandmark[] | null | undefined,
    timeSec: number,
    confidencePercent: number
  ): ExerciseDetectionResult {
    const feat = extractExerciseFeatures(landmarks, timeSec, confidencePercent);
    if (!feat) {
      return this.stableResult;
    }

    this.frames.push(feat);
    if (this.frames.length > this.maxFrames) {
      this.frames.shift();
    }

    const latest = classifyExerciseWindow(this.frames);
    this.recentPredictions.push(latest.movementId);
    if (this.recentPredictions.length > this.historySize) {
      this.recentPredictions.shift();
    }

    // Majority vote stabilization over recent predictions
    const counts = new Map<MovementId, number>();
    for (const id of this.recentPredictions) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }

    let winner: MovementId = latest.movementId;
    let maxVotes = 0;
    counts.forEach((count, id) => {
      if (count > maxVotes) {
        maxVotes = count;
        winner = id;
      }
    });

    if (winner === latest.movementId && maxVotes >= 2) {
      this.stableResult = latest;
    } else if (this.stableResult.status === 'unclear' && maxVotes >= 3) {
      this.stableResult = {
        ...latest,
        movementId: winner,
        exerciseName: MOVEMENT_NAMES[winner],
      };
    }

    return this.stableResult;
  }

  getLatest(): ExerciseDetectionResult {
    return this.stableResult;
  }
}
