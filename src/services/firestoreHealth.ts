import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { HealthProfile, RecoveryPlan } from '../types/coaching';

const LOCAL_HEALTH_KEY = 'movement_coach_health_profile_v1';
const LOCAL_RECOVERY_KEY = 'movement_coach_recovery_plan_v1';

/**
 * Loads the authenticated user's optional health profile and recovery plan
 * strictly from their own Firestore document (users/{uid}).
 * Medical info is NEVER sent to Adaption Labs or third-party AI services.
 */
export async function fetchUserHealthData(uid: string): Promise<{
  healthProfile: HealthProfile | null;
  recoveryPlan: RecoveryPlan | null;
}> {
  if (!db) {
    return { healthProfile: null, recoveryPlan: null };
  }
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) {
    return { healthProfile: null, recoveryPlan: null };
  }
  const data = snap.data() as {
    healthProfile?: HealthProfile;
    recoveryPlan?: RecoveryPlan;
  };
  return {
    healthProfile: data.healthProfile ?? null,
    recoveryPlan: data.recoveryPlan ?? null,
  };
}

export async function saveUserHealthProfile(
  uid: string,
  healthProfile: HealthProfile
): Promise<void> {
  if (!db) {
    throw new Error('Firestore is not configured.');
  }
  const clean = JSON.parse(
    JSON.stringify({
      ...healthProfile,
      updatedAt: new Date().toISOString(),
    })
  ) as HealthProfile;

  await setDoc(
    doc(db, 'users', uid),
    {
      uid,
      healthProfile: clean,
      updatedAt: clean.updatedAt,
    },
    { merge: true }
  );
}

export async function saveUserRecoveryPlan(
  uid: string,
  recoveryPlan: RecoveryPlan
): Promise<void> {
  if (!db) {
    throw new Error('Firestore is not configured.');
  }
  const clean = JSON.parse(
    JSON.stringify({
      ...recoveryPlan,
      updatedAt: new Date().toISOString(),
    })
  ) as RecoveryPlan;

  await setDoc(
    doc(db, 'users', uid),
    {
      uid,
      recoveryPlan: clean,
      updatedAt: clean.updatedAt,
    },
    { merge: true }
  );
}

export function loadLocalHealthData(): {
  healthProfile: HealthProfile | null;
  recoveryPlan: RecoveryPlan | null;
} {
  try {
    const rawHealth = localStorage.getItem(LOCAL_HEALTH_KEY);
    const rawPlan = localStorage.getItem(LOCAL_RECOVERY_KEY);
    return {
      healthProfile: rawHealth ? (JSON.parse(rawHealth) as HealthProfile) : null,
      recoveryPlan: rawPlan ? (JSON.parse(rawPlan) as RecoveryPlan) : null,
    };
  } catch {
    return { healthProfile: null, recoveryPlan: null };
  }
}

export function saveLocalHealthProfile(profile: HealthProfile | null): void {
  try {
    if (!profile) {
      localStorage.removeItem(LOCAL_HEALTH_KEY);
    } else {
      localStorage.setItem(LOCAL_HEALTH_KEY, JSON.stringify(profile));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function saveLocalRecoveryPlan(plan: RecoveryPlan | null): void {
  try {
    if (!plan) {
      localStorage.removeItem(LOCAL_RECOVERY_KEY);
    } else {
      localStorage.setItem(LOCAL_RECOVERY_KEY, JSON.stringify(plan));
    }
  } catch {
    // Ignore storage quota errors
  }
}
