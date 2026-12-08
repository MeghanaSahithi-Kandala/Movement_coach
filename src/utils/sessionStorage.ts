import { RecordedSession } from '../types/coaching';

const STORAGE_KEY = 'strideform_sessions_v1';

export function loadSavedSessions(): RecordedSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Ephemeral blob URLs do not persist across browser reloads
    return parsed.map((item) => ({
      ...item,
      videoUrl: undefined,
    }));
  } catch {
    return [];
  }
}

export function saveSessionsList(sessions: RecordedSession[]): void {
  try {
    const serializable = sessions.slice(0, 20).map((s) => ({
      ...s,
      videoUrl: undefined,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
