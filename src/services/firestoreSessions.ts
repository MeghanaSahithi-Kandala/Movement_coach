import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { RecordedSession } from '../types/coaching';
import { loadSavedSessions } from '../utils/sessionStorage';

/**
 * Strips ephemeral browser blob URLs and ensures only pose-derived summaries,
 * observations, and coaching feedback are persisted to Firestore.
 * Raw camera videos and full frame/landmark arrays are NEVER saved.
 */
function sanitizeSessionForFirestore(
  uid: string,
  session: RecordedSession
): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    id: session.id,
    uid,
    movementId: session.movementId,
    exerciseName: session.exerciseName ?? session.detectedExercise?.exerciseName ?? session.movementId,
    source: session.source,
    selectionMode: session.selectionMode ?? 'manual',
    completionStatus: session.completionStatus ?? 'completed',
    createdAt: session.createdAt,
    durationSec: Number.isFinite(session.durationSec) ? Math.max(0, session.durationSec) : 0,
    stabilityPercent: Number.isFinite(session.stabilityPercent) ? session.stabilityPercent : 0,
    cameraSteadinessLabel: session.cameraSteadinessLabel,
    cueStatuses: session.cueStatuses ?? {},
    notes: session.notes ?? '',
  };

  if (typeof session.repetitions === 'number' && Number.isFinite(session.repetitions)) {
    clean.repetitions = session.repetitions;
  }
  if (session.detectedExercise) {
    clean.detectedExercise = session.detectedExercise;
  }
  if (session.poseAnalysis) {
    clean.poseAnalysis = session.poseAnalysis;
  }
  if (Array.isArray(session.replayPoseFrames) && session.replayPoseFrames.length > 0) {
    // Ensure pts is always a flat number[] (Firestore rejects nested arrays)
    clean.replayPoseFrames = session.replayPoseFrames.slice(0, 48).map((frame) => ({
      t: frame.t,
      pts: Array.isArray(frame.pts) ? frame.pts.flat() : [],
    }));
  }
  if (session.coachingFeedback) {
    clean.coachingFeedback = session.coachingFeedback;
  }
  if (session.qualityScore) {
    clean.qualityScore = session.qualityScore;
  }
  if (typeof session.setsCompleted === 'number') {
    clean.setsCompleted = session.setsCompleted;
  }
  if (typeof session.weightKg === 'number') {
    clean.weightKg = session.weightKg;
  }
  if (session.difficulty) {
    clean.difficulty = session.difficulty;
  }
  if (session.discomfortReport) {
    clean.discomfortReport = session.discomfortReport;
  }
  if (typeof session.sampleStartOffsetSec === 'number') {
    clean.sampleStartOffsetSec = session.sampleStartOffsetSec;
  }

  return JSON.parse(JSON.stringify(clean)) as Record<string, unknown>;
}

/**
 * Loads all workout sessions belonging strictly to the authenticated Firebase UID.
 */
export async function fetchUserSessions(uid: string): Promise<RecordedSession[]> {
  if (!db) {
    return [];
  }
  const colRef = collection(db, 'users', uid, 'sessions');
  const q = query(colRef, orderBy('createdAt', 'desc'));
  const snapshot = await getDocs(q);

  return snapshot.docs.map((docSnap) => {
    const data = docSnap.data() as RecordedSession;
    return {
      ...data,
      id: data.id || docSnap.id,
      uid,
      videoUrl: undefined,
    };
  });
}

/**
 * Saves or updates a single session under users/{uid}/sessions/{sessionId}.
 */
export async function saveUserSession(
  uid: string,
  session: RecordedSession
): Promise<void> {
  if (!db) {
    throw new Error('Firestore is not configured.');
  }
  const docRef = doc(db, 'users', uid, 'sessions', session.id);
  const payload = sanitizeSessionForFirestore(uid, session);
  await setDoc(docRef, payload, { merge: true });
}

/**
 * Deletes a single session belonging strictly to users/{uid}/sessions/{sessionId}.
 */
export async function deleteUserSession(
  uid: string,
  sessionId: string
): Promise<void> {
  if (!db) {
    throw new Error('Firestore is not configured.');
  }
  const docRef = doc(db, 'users', uid, 'sessions', sessionId);
  await deleteDoc(docRef);
}

/**
 * Copies existing LocalStorage sessions (strideform_sessions_v1) into the
 * authenticated user's Firestore collection without deleting local history.
 */
export async function migrateLocalSessionsToFirestore(
  uid: string,
  existingCloudIds: Set<string>
): Promise<number> {
  if (!db) {
    throw new Error('Firestore is not configured.');
  }

  const localSessions = loadSavedSessions();
  const pending = localSessions.filter((s) => s.id && !existingCloudIds.has(s.id));
  if (pending.length === 0) {
    return 0;
  }

  const batch = writeBatch(db);
  for (const session of pending) {
    const docRef = doc(db, 'users', uid, 'sessions', session.id);
    batch.set(docRef, sanitizeSessionForFirestore(uid, session), { merge: true });
  }
  await batch.commit();

  try {
    await updateDoc(doc(db, 'users', uid), {
      migratedLocalSessions: true,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    // Non-fatal metadata update failure
  }

  return pending.length;
}
