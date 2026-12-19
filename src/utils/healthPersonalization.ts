import type {
  DiscomfortReport,
  HealthConditionCategory,
  HealthProfile,
  MovementId,
  RecoveryPlan,
} from '../types/coaching';

export const HEALTH_CATEGORY_OPTIONS: Array<{
  id: HealthConditionCategory;
  label: string;
  description: string;
}> = [
  { id: 'none', label: 'No known medical restrictions', description: 'General fitness and form coaching.' },
  { id: 'fracture_recovery', label: 'Fracture recovery', description: 'Follow prescribed loading and range limits.' },
  { id: 'post_surgery', label: 'Post-surgery recovery', description: 'Respect surgical stage and clearance.' },
  { id: 'knee_limitation', label: 'Knee-related limitations', description: 'Avoid unapproved impact or deep bending.' },
  { id: 'wrist_limitation', label: 'Wrist-related limitations', description: 'Avoid unsupported wrist loading unless cleared.' },
  { id: 'shoulder_limitation', label: 'Shoulder-related limitations', description: 'Limit overhead or loaded reach as directed.' },
  { id: 'hip_limitation', label: 'Hip-related limitations', description: 'Respect depth, pivot, and stride limits.' },
  { id: 'back_limitation', label: 'Back-related limitations', description: 'Avoid unapproved spinal loading or flexion.' },
  { id: 'balance_mobility', label: 'Balance & mobility difficulties', description: 'Prioritize stable, supported movements.' },
  { id: 'other', label: 'Other medical conditions', description: 'Follow your healthcare professional guidance.' },
];

export const CONCERNING_SYMPTOMS = [
  'New or worsening pain',
  'Sharp pain',
  'Numbness or tingling',
  'Sudden weakness',
  'Noticeable swelling',
  'Dizziness or instability',
] as const;

export interface MovementSafetyAssessment {
  status: 'permitted' | 'caution' | 'restricted' | 'unconfirmed';
  headline: string;
  reasons: string[];
  recommendedAction: string;
}

const DEFAULT_RESTRICTED_KEYWORDS: Partial<Record<HealthConditionCategory, MovementId[]>> = {
  knee_limitation: ['jump_landing', 'squat', 'lunge', 'running'],
  hip_limitation: ['jump_landing', 'lunge', 'running'],
  back_limitation: ['jump_landing', 'running'],
  balance_mobility: ['jump_landing', 'lunge', 'running'],
};

const MOVEMENT_KEYWORDS: Record<MovementId, string[]> = {
  squat: ['squat', 'deep squat', 'knee bend'],
  jump_landing: ['jump', 'jumping', 'plyometric', 'impact', 'hop', 'landing'],
  lunge: ['lunge', 'split squat', 'step'],
  running: ['run', 'running', 'jog', 'sprint', 'impact'],
  general: ['general'],
};

export function createEmptyHealthProfile(): HealthProfile {
  return {
    consentGiven: false,
    categories: ['none'],
    affectedBodyPart: '',
    affectedSide: 'none',
    recoveryStage: 'not_applicable',
    mobilityLimitations: '',
    medicalClearanceStatus: 'not_specified',
    approvedMovements: [],
    restrictedMovements: [],
    professionalInstructions: '',
    updatedAt: new Date().toISOString(),
  };
}

export function createEmptyRecoveryPlan(): RecoveryPlan {
  return {
    exercises: [],
    permittedMovements: [],
    restrictedMovements: [],
    professionalInstructions: '',
    updatedAt: new Date().toISOString(),
  };
}

function textMatchesMovement(text: string, movementId: MovementId): boolean {
  const lower = text.toLowerCase();
  return MOVEMENT_KEYWORDS[movementId].some((kw) => lower.includes(kw));
}

/**
 * Evaluates a movement against the user's optional health profile and
 * recovery plan. Never overrides healthcare-professional restrictions or
 * guesses medical clearance.
 */
export function assessMovementSafety(
  movementId: MovementId,
  healthProfile: HealthProfile | null,
  recoveryPlan: RecoveryPlan | null
): MovementSafetyAssessment {
  if (!healthProfile || !healthProfile.consentGiven) {
    if (recoveryPlan && recoveryPlan.restrictedMovements.some((r) => textMatchesMovement(r, movementId))) {
      return {
        status: 'restricted',
        headline: 'Listed as restricted in your Recovery Plan',
        reasons: ['This movement matches a restriction you added to My Recovery Plan.'],
        recommendedAction: 'Skip this movement unless your doctor or physiotherapist explicitly clears it.',
      };
    }
    return {
      status: 'permitted',
      headline: 'No health restrictions recorded',
      reasons: [],
      recommendedAction: 'Stop any movement that causes pain or discomfort.',
    };
  }

  const activeCategories = healthProfile.categories.filter((c) => c !== 'none');
  const reasons: string[] = [];

  // 1. Explicit text restrictions from Health Profile or Recovery Plan ALWAYS win
  const allRestrictedText = [
    ...healthProfile.restrictedMovements,
    ...(recoveryPlan?.restrictedMovements ?? []),
  ];
  const matchedRestriction = allRestrictedText.find((r) => textMatchesMovement(r, movementId));
  if (matchedRestriction) {
    return {
      status: 'restricted',
      headline: 'Restricted by your recorded instructions',
      reasons: [`Matches recorded restriction: "${matchedRestriction}".`],
      recommendedAction:
        'Do not perform this movement unless cleared by your healthcare professional.',
    };
  }

  // 2. Pending clearance blocks non-general movements until cleared
  if (
    healthProfile.medicalClearanceStatus === 'restricted_pending_clearance' &&
    movementId !== 'general'
  ) {
    return {
      status: 'restricted',
      headline: 'Pending medical clearance',
      reasons: [
        'Your health profile indicates you are awaiting clearance from a healthcare professional.',
      ],
      recommendedAction:
        'Confirm which movements are safe with your doctor or physiotherapist before continuing.',
    };
  }

  // 3. Explicit approved list check
  const hasExplicitApprovals = healthProfile.approvedMovements.length > 0;
  const isExplicitlyApproved = healthProfile.approvedMovements.includes(movementId);
  if (hasExplicitApprovals && !isExplicitlyApproved && movementId !== 'general') {
    return {
      status: 'unconfirmed',
      headline: 'Not in your approved exercise list',
      reasons: [
        'This exercise is not currently listed among the movements approved by your healthcare professional.',
      ],
      recommendedAction:
        'Obtain professional guidance before performing movements outside your approved plan.',
    };
  }

  // 4. Category-based caution checks (never treated as universal diagnosis)
  for (const cat of activeCategories) {
    const flagged = DEFAULT_RESTRICTED_KEYWORDS[cat];
    if (flagged && flagged.includes(movementId)) {
      if (cat === 'knee_limitation') {
        reasons.push('You recorded a knee-related limitation — high-impact or deep-bend movements may require modification.');
      } else if (cat === 'hip_limitation') {
        reasons.push('You recorded a hip-related limitation — follow your prescribed depth and stride limits.');
      } else if (cat === 'back_limitation') {
        reasons.push('You recorded a back-related limitation — avoid unapproved impact or spinal loading.');
      } else if (cat === 'balance_mobility') {
        reasons.push('You recorded balance/mobility difficulties — prioritize stable, supported movements.');
      }
    }
  }

  if (
    (activeCategories.includes('fracture_recovery') || activeCategories.includes('post_surgery')) &&
    !isExplicitlyApproved &&
    movementId !== 'general'
  ) {
    reasons.push(
      'During fracture or post-surgery recovery, only perform exercises explicitly approved by your healthcare professional.'
    );
  }

  if (activeCategories.includes('wrist_limitation') && movementId === 'general') {
    reasons.push(
      'Remember to avoid unsupported wrist loading unless explicitly cleared by your healthcare professional.'
    );
  }

  if (reasons.length > 0) {
    return {
      status: 'caution',
      headline: isExplicitlyApproved
        ? 'Approved with recovery precautions'
        : 'Check against your professional instructions',
      reasons,
      recommendedAction:
        'Follow your physiotherapist or doctor’s prescribed range and stop immediately if you feel pain.',
    };
  }

  return {
    status: 'permitted',
    headline: isExplicitlyApproved
      ? 'Included in your approved plan'
      : 'No direct conflict with your recorded profile',
    reasons: [],
    recommendedAction: 'Move comfortably and stop if you experience new or worsening discomfort.',
  };
}

export interface DiscomfortSafetyGuidance {
  severity: 'ok' | 'caution' | 'stop' | 'urgent';
  title: string;
  message: string;
}

/**
 * Evaluates user-reported discomfort/symptoms and returns safe, non-diagnostic
 * guidance. Never tells users to exercise through pain.
 */
export function evaluateDiscomfortSafety(
  report: DiscomfortReport | undefined
): DiscomfortSafetyGuidance {
  if (!report || report.level === 'none') {
    return {
      severity: 'ok',
      title: 'No discomfort reported',
      message: 'Continue following your approved plan and listen to your body.',
    };
  }

  const symptoms = report.symptoms ?? [];
  const hasUrgentRedFlag = symptoms.some((s) =>
    ['Numbness or tingling', 'Sudden weakness', 'Dizziness or instability'].includes(s)
  );

  if (report.level === 'severe' || hasUrgentRedFlag) {
    return {
      severity: 'urgent',
      title: 'Stop exercising and seek medical assessment',
      message:
        'Severe pain, numbness, sudden weakness, or dizziness should be evaluated promptly by a healthcare professional. If symptoms are sudden or severe, contact emergency services.',
    };
  }

  if (report.level === 'moderate' || symptoms.length > 0) {
    return {
      severity: 'stop',
      title: 'Pause this session and check with a professional',
      message:
        'Do not push through moderate, sharp, or worsening discomfort. Stop the exercise and consult your doctor or physiotherapist before repeating it.',
    };
  }

  return {
    severity: 'caution',
    title: 'Mild discomfort noted',
    message:
      'Reduce intensity or stop if discomfort increases. Mention persistent discomfort to your healthcare professional.',
  };
}
