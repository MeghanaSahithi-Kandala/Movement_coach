import type {
  ExerciseDetectionResult,
  ExerciseQualityScore,
  MovementId,
  PoseClipAnalysis,
  QualityComponents,
} from '../types/coaching';

function clampScore(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

/**
 * Computes an exercise-specific Movement Quality Score (0–100) from MediaPipe
 * pose observations. Never uses a single universal formula, never produces a
 * medical score, and returns `insufficient_data` when visibility or frame count
 * is unreliable.
 */
export function computeExerciseQualityScore(
  movementId: MovementId,
  poseAnalysis: PoseClipAnalysis | undefined,
  detectedExercise: ExerciseDetectionResult | undefined,
  stabilityPercent: number
): ExerciseQualityScore {
  if (
    !poseAnalysis ||
    !poseAnalysis.hasLowerBodyData ||
    poseAnalysis.clearFramesUsed < 3 ||
    poseAnalysis.avgConfidencePercent < 60
  ) {
    return {
      status: 'insufficient_data',
      exerciseType: movementId,
      reason:
        'Not enough clear, high-confidence frames were captured to reliably score this movement.',
      note: 'Movement quality score is skipped whenever camera angle or visibility is insufficient.',
    };
  }

  const conf = poseAnalysis.avgConfidencePercent;
  const kneeBend = poseAnalysis.kneeBendDeg ?? 0;
  const leftKnee = poseAnalysis.leftKneeBendDeg ?? kneeBend;
  const rightKnee = poseAnalysis.rightKneeBendDeg ?? kneeBend;
  const lrDiff = Math.abs(leftKnee - rightKnee);
  const symmetryPct = clampScore(100 - lrDiff * 2.2);

  const alignedBonus =
    poseAnalysis.inwardKneeCheck?.status === 'Aligned'
      ? 92
      : poseAnalysis.inwardKneeCheck?.status === 'Slight inward movement'
      ? 72
      : poseAnalysis.inwardKneeCheck?.status === 'Noticeable inward movement'
      ? 52
      : 75; // side angle not measurable

  let components: QualityComponents;
  let weights: QualityComponents;

  if (movementId === 'jump_landing') {
    const rangeScore = kneeBend >= 40 ? 92 : kneeBend >= 25 ? 78 : kneeBend >= 15 ? 60 : 42;
    const phaseScore = poseAnalysis.jumpDetected ? 92 : 55;
    components = {
      consistency: clampScore((conf + stabilityPercent) / 2),
      control: clampScore(alignedBonus),
      range: clampScore(rangeScore),
      symmetry: symmetryPct,
      phaseCompletion: phaseScore,
    };
    weights = { consistency: 0.2, control: 0.25, range: 0.2, symmetry: 0.2, phaseCompletion: 0.15 };
  } else if (movementId === 'squat') {
    const rangeScore = kneeBend >= 75 ? 94 : kneeBend >= 55 ? 82 : kneeBend >= 35 ? 68 : 48;
    const reps = detectedExercise?.estimatedReps ?? 1;
    components = {
      consistency: clampScore((conf + stabilityPercent) / 2),
      control: clampScore(alignedBonus),
      range: clampScore(rangeScore),
      symmetry: symmetryPct,
      phaseCompletion: clampScore(reps >= 1 ? 88 : 65),
    };
    weights = { consistency: 0.2, control: 0.25, range: 0.25, symmetry: 0.2, phaseCompletion: 0.1 };
  } else if (movementId === 'lunge') {
    // Lunges are intentionally asymmetric — do NOT penalize left/right knee bend difference
    const rangeScore = kneeBend >= 50 ? 90 : kneeBend >= 30 ? 74 : 52;
    components = {
      consistency: clampScore((conf + stabilityPercent) / 2),
      control: clampScore(alignedBonus),
      range: clampScore(rangeScore),
      symmetry: clampScore(Math.max(70, conf - 5)),
      phaseCompletion: clampScore(detectedExercise?.status === 'detected' ? 88 : 70),
    };
    weights = { consistency: 0.25, control: 0.3, range: 0.25, symmetry: 0.05, phaseCompletion: 0.15 };
  } else if (movementId === 'running') {
    components = {
      consistency: clampScore((conf + stabilityPercent) / 2),
      control: clampScore(stabilityPercent),
      range: clampScore(Math.min(92, 55 + kneeBend * 0.7)),
      symmetry: clampScore(Math.max(60, 100 - lrDiff * 1.4)),
      phaseCompletion: clampScore(detectedExercise?.status === 'detected' ? 90 : 72),
    };
    weights = { consistency: 0.3, control: 0.25, range: 0.15, symmetry: 0.2, phaseCompletion: 0.1 };
  } else {
    components = {
      consistency: clampScore((conf + stabilityPercent) / 2),
      control: clampScore(stabilityPercent),
      range: clampScore(Math.min(90, 50 + kneeBend * 0.6)),
      symmetry: symmetryPct,
      phaseCompletion: clampScore(poseAnalysis.clearFramesUsed >= 8 ? 85 : 70),
    };
    weights = { consistency: 0.3, control: 0.25, range: 0.15, symmetry: 0.2, phaseCompletion: 0.1 };
  }

  const overallScore = clampScore(
    components.consistency * weights.consistency +
      components.control * weights.control +
      components.range * weights.range +
      components.symmetry * weights.symmetry +
      components.phaseCompletion * weights.phaseCompletion
  );

  return {
    status: 'scored',
    overallScore,
    components,
    exerciseType: movementId,
    leftRightSymmetryPct: symmetryPct,
    note: 'Movement quality estimate based on camera visibility and MediaPipe landmarks — not a medical score or measure of healing.',
  };
}
