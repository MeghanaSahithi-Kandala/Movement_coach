import { EXERCISE_LIBRARY } from '../data/exerciseLibrary';
import type {
  FitnessPreferences,
  HealthProfile,
  LibraryExercise,
  RecoveryPlan,
} from '../types/coaching';

export interface RecommendedExercise {
  exercise: LibraryExercise;
  sets: string;
  reps: string;
  restSec: number;
  targetIntensity: string;
  safetyNote: string;
  requiresClinicianConfirmation: boolean;
}

export interface GeneratedWorkoutPlan {
  title: string;
  summary: string;
  medicalPriorityApplied: boolean;
  items: RecommendedExercise[];
  excludedCount: number;
  note: string;
}

export function createDefaultFitnessPreferences(): FitnessPreferences {
  return {
    gender: 'prefer_not_to_say',
    experience: 'beginner',
    goal: 'general_fitness',
    activityLevel: 'light',
    preferredDurationMin: 20,
    availableEquipment: ['none'],
    updatedAt: new Date().toISOString(),
  };
}

function collectRestrictionText(
  healthProfile: HealthProfile | null,
  recoveryPlan: RecoveryPlan | null
): string[] {
  const raw: string[] = [];
  if (healthProfile?.consentGiven) {
    raw.push(...healthProfile.categories.filter((c) => c !== 'none'));
    if (healthProfile.affectedBodyPart) raw.push(healthProfile.affectedBodyPart);
    raw.push(...healthProfile.restrictedMovements);
    if (healthProfile.mobilityLimitations) raw.push(healthProfile.mobilityLimitations);
    for (const injury of healthProfile.injuries ?? []) {
      raw.push(injury.injuryType, injury.affectedBodyPart);
      raw.push(...injury.restrictedMovements, ...injury.discomfortMovements);
    }
  }
  if (recoveryPlan) {
    raw.push(...recoveryPlan.restrictedMovements);
  }
  return raw.map((s) => s.toLowerCase().trim()).filter(Boolean);
}

/**
 * Checks whether an exercise conflicts with recorded health restrictions.
 * Medical restrictions ALWAYS override general fitness goals or gender collections.
 */
export function isExerciseEligible(
  exercise: LibraryExercise,
  healthProfile: HealthProfile | null,
  recoveryPlan: RecoveryPlan | null
): { eligible: boolean; reason?: string } {
  const restrictions = collectRestrictionText(healthProfile, recoveryPlan);

  if (
    healthProfile?.consentGiven &&
    healthProfile.medicalClearanceStatus === 'restricted_pending_clearance' &&
    exercise.requiresProfessionalApproval
  ) {
    return {
      eligible: false,
      reason: 'Awaiting medical clearance for movements requiring approval.',
    };
  }

  for (const contra of exercise.contraindications) {
    const lc = contra.toLowerCase();
    for (const r of restrictions) {
      if (
        (r.includes('wrist') && lc.includes('wrist')) ||
        (r.includes('knee') && lc.includes('knee')) ||
        (r.includes('hip') && lc.includes('hip')) ||
        (r.includes('shoulder') && lc.includes('shoulder')) ||
        (r.includes('back') && lc.includes('back')) ||
        (r.includes('jump') && lc.includes('jump')) ||
        (r.includes('run') && lc.includes('run')) ||
        (r.includes('lunge') && lc.includes('lunge')) ||
        (r.includes('squat') && lc.includes('squat')) ||
        (r.includes('balance') && lc.includes('balance')) ||
        (r.includes('fracture') && lc.includes('fracture')) ||
        (r.includes('surgery') && (lc.includes('post-op') || lc.includes('acute')))
      ) {
        return {
          eligible: false,
          reason: `Excluded to respect recorded limitation/restriction ("${r}").`,
        };
      }
    }
  }

  return { eligible: true };
}

/**
 * Generates an individualized workout plan using fitness preferences first,
 * while strictly applying medical restrictions as a hard priority filter.
 * Never uses fixed gender-based reps, sets, or intensity assumptions.
 */
export function generatePersonalizedWorkout(
  prefs: FitnessPreferences,
  healthProfile: HealthProfile | null,
  recoveryPlan: RecoveryPlan | null
): GeneratedWorkoutPlan {
  const hasMedicalContext = Boolean(
    (healthProfile?.consentGiven &&
      (healthProfile.categories.some((c) => c !== 'none') ||
        healthProfile.restrictedMovements.length > 0 ||
        (healthProfile.injuries?.length ?? 0) > 0)) ||
      (recoveryPlan && recoveryPlan.restrictedMovements.length > 0)
  );

  let excludedCount = 0;

  const eligible = EXERCISE_LIBRARY.filter((ex) => {
    const equipOk = ex.requiredEquipment.every(
      (eq) => eq === 'none' || prefs.availableEquipment.includes(eq)
    );
    if (!equipOk) return false;

    const check = isExerciseEligible(ex, healthProfile, recoveryPlan);
    if (!check.eligible) {
      excludedCount += 1;
      return false;
    }
    return true;
  });

  // Prioritize exercises matching goal & experience (never limiting library by gender)
  const scored = eligible
    .map((ex) => {
      let score = 0;
      if (ex.categories.includes(prefs.goal)) score += 4;
      if (ex.difficulty === prefs.experience) score += 3;
      if (prefs.gender === 'male' && ex.categories.includes('male_oriented')) score += 1;
      if (prefs.gender === 'female' && ex.categories.includes('female_oriented')) score += 1;
      if (hasMedicalContext && !ex.requiresProfessionalApproval) score += 2;
      return { ex, score };
    })
    .sort((a, b) => b.score - a.score);

  const targetCount =
    prefs.preferredDurationMin >= 40 ? 6 : prefs.preferredDurationMin >= 25 ? 5 : 4;
  const chosen = scored.slice(0, targetCount).map(({ ex }) => {
    const sets =
      prefs.experience === 'beginner'
        ? `${ex.defaultSetsRange[0]} sets`
        : `${ex.defaultSetsRange[1]} sets`;
    const targetIntensity = hasMedicalContext
      ? 'Gentle / pain-free only'
      : prefs.experience === 'beginner'
      ? 'Light–moderate (focus on control)'
      : prefs.experience === 'intermediate'
      ? 'Moderate (steady form)'
      : 'Moderate–challenging (high control)';

    return {
      exercise: ex,
      sets,
      reps: ex.defaultRepsLabel,
      restSec: ex.restSec,
      targetIntensity,
      safetyNote: ex.requiresProfessionalApproval
        ? 'Confirm suitability with a doctor or physiotherapist if you have any active injury.'
        : 'Stop immediately if you feel sharp, new, or worsening pain.',
      requiresClinicianConfirmation: ex.requiresProfessionalApproval || hasMedicalContext,
    };
  });

  return {
    title: hasMedicalContext
      ? 'Restriction-aware movement plan proposal'
      : `${prefs.experience.charAt(0).toUpperCase() + prefs.experience.slice(1)} ${prefs.goal.replace(/_/g, ' ')} plan`,
    summary: hasMedicalContext
      ? `Filtered ${excludedCount} conflicting exercise${excludedCount === 1 ? '' : 's'} using your recorded health restrictions.`
      : `Built from your goal, experience, equipment, and ${prefs.preferredDurationMin}-minute target duration. Full exercise library remains accessible.`,
    medicalPriorityApplied: hasMedicalContext,
    items: chosen,
    excludedCount,
    note: hasMedicalContext
      ? 'Proposal only — review with your doctor or physiotherapist before starting or progressing.'
      : 'Sets, reps, and intensity are tailored to experience and goals, not fixed gender assumptions.',
  };
}

/**
 * Generates a conservative, clinician-review Smart Recovery Plan proposal
 * strictly from the reviewed exercise library (never invents medical protocols).
 */
export function generateSmartRecoveryProposal(
  healthProfile: HealthProfile | null,
  recoveryPlan: RecoveryPlan | null
): {
  status: 'proposal' | 'needs_professional_guidance';
  headline: string;
  items: RecommendedExercise[];
  excludedCount: number;
  message: string;
} {
  if (!healthProfile?.consentGiven) {
    return {
      status: 'needs_professional_guidance',
      headline: 'Complete your optional Health Profile first',
      items: [],
      excludedCount: 0,
      message:
        'Add your injury details, restrictions, and medical clearance status in Health Profile so the Smart Recovery Planner can filter eligible low-impact options.',
    };
  }

  let excludedCount = 0;
  const eligible = EXERCISE_LIBRARY.filter((ex) => {
    if (ex.requiresProfessionalApproval) {
      excludedCount += 1;
      return false;
    }
    const check = isExerciseEligible(ex, healthProfile, recoveryPlan);
    if (!check.eligible) {
      excludedCount += 1;
      return false;
    }
    return true;
  });

  if (eligible.length === 0) {
    return {
      status: 'needs_professional_guidance',
      headline: 'Professional guidance required',
      items: [],
      excludedCount,
      message:
        'No reviewed exercises in the built-in library clearly fit all recorded restrictions. Please ask your doctor or physiotherapist for a custom exercise protocol.',
    };
  }

  return {
    status: 'proposal',
    headline: 'Conservative recovery-plan proposal (pending clinician review)',
    excludedCount,
    message:
      'These low-impact options do not conflict with your recorded restrictions, but they are NOT a medical prescription. Confirm every exercise with your doctor or physiotherapist before starting.',
    items: eligible.slice(0, 4).map((ex) => ({
      exercise: ex,
      sets: '1–2 sets',
      reps: ex.defaultRepsLabel,
      restSec: Math.max(60, ex.restSec),
      targetIntensity: 'Very gentle / strictly pain-free',
      safetyNote: ex.protocolSource,
      requiresClinicianConfirmation: true,
    })),
  };
}
