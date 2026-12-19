import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  Compass,
  History,
  LayoutDashboard,
  User as UserIcon,
} from 'lucide-react';
import {
  AppView,
  FitnessPreferences,
  HealthProfile,
  MovementId,
  PreviewSource,
  RecordedSession,
  RecoveryPlan,
} from './types/coaching';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AuthView } from './components/AuthView';
import { DashboardView } from './components/DashboardView';
import { ProgramsView } from './components/ProgramsView';
import { MovementPickerView } from './components/MovementPickerView';
import { CameraSetupView } from './components/CameraSetupView';
import { CoachingReviewView } from './components/CoachingReviewView';
import { PerformanceProgressView } from './components/PerformanceProgressView';
import { SessionsView } from './components/SessionsView';
import { HealthProfileView } from './components/HealthProfileView';
import { RecoveryPlanView } from './components/RecoveryPlanView';
import { RecoveryProgressView } from './components/RecoveryProgressView';
import { ProfileView } from './components/ProfileView';
import { computeExerciseQualityScore } from './utils/movementQuality';
import { loadSavedSessions, saveSessionsList } from './utils/sessionStorage';
import {
  deleteUserSession,
  fetchUserSessions,
  migrateLocalSessionsToFirestore,
  saveUserSession,
} from './services/firestoreSessions';
import {
  fetchUserHealthData,
  loadLocalFitnessPreferences,
  loadLocalHealthData,
  saveLocalFitnessPreferences,
  saveLocalHealthProfile,
  saveLocalRecoveryPlan,
  saveUserFitnessPreferences,
  saveUserHealthProfile,
  saveUserRecoveryPlan,
} from './services/firestoreHealth';

function MovementCoachShell() {
  const {
    user,
    profile,
    loading: authLoading,
    isConfigured,
    isLocalPreviewMode,
  } = useAuth();

  const [view, setView] = useState<AppView>('dashboard');
  const [selectedMovementId, setSelectedMovementId] =
    useState<MovementId>('jump_landing');
  const [preferredSource, setPreferredSource] = useState<PreviewSource>('camera');
  const [sessions, setSessions] = useState<RecordedSession[]>([]);
  const [healthProfile, setHealthProfile] = useState<HealthProfile | null>(null);
  const [recoveryPlan, setRecoveryPlan] = useState<RecoveryPlan | null>(null);
  const [fitnessPreferences, setFitnessPreferences] =
    useState<FitnessPreferences | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState<boolean>(false);
  const [sessionsError, setSessionsError] = useState<string>('');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [localSessionCount, setLocalSessionCount] = useState<number>(
    () => loadSavedSessions().length
  );

  const isCloudSynced = Boolean(isConfigured && user);

  // Load sessions strictly for the authenticated Firebase UID (or localStorage in preview mode)
  useEffect(() => {
    let cancelled = false;

    if (!user && !isLocalPreviewMode) {
      setView('dashboard');
      setActiveSessionId(null);
    }

    async function load() {
      setSessionsError('');
      if (isConfigured && user) {
        setSessionsLoading(true);
        try {
          const [remote, healthData] = await Promise.all([
            fetchUserSessions(user.uid),
            fetchUserHealthData(user.uid),
          ]);
          if (!cancelled) {
            setSessions(remote);
            setHealthProfile(healthData.healthProfile);
            setRecoveryPlan(healthData.recoveryPlan);
            setFitnessPreferences(healthData.fitnessPreferences);
          }
        } catch (err) {
          if (!cancelled) {
            setSessionsError(
              err instanceof Error
                ? `Could not load your saved workouts: ${err.message}`
                : 'Could not load your saved workouts from Firestore.'
            );
            setSessions([]);
          }
        } finally {
          if (!cancelled) {
            setSessionsLoading(false);
          }
        }
        return;
      }

      if (isLocalPreviewMode) {
        const local = loadSavedSessions();
        const localHealth = loadLocalHealthData();
        const localPrefs = loadLocalFitnessPreferences();
        if (!cancelled) {
          setSessions(local);
          setHealthProfile(localHealth.healthProfile);
          setRecoveryPlan(localHealth.recoveryPlan);
          setFitnessPreferences(localPrefs);
          setLocalSessionCount(local.length);
        }
      } else {
        if (!cancelled) {
          setSessions([]);
          setHealthProfile(null);
          setRecoveryPlan(null);
          setFitnessPreferences(null);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [isConfigured, user, isLocalPreviewMode]);

  // Persist to localStorage ONLY when operating in local preview mode
  useEffect(() => {
    if (!isCloudSynced && isLocalPreviewMode) {
      saveSessionsList(sessions);
      setLocalSessionCount(sessions.length);
    }
  }, [sessions, isCloudSynced, isLocalPreviewMode]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;

  const handleStartMovement = useCallback(
    (movementId: MovementId = selectedMovementId, initialSource: PreviewSource = 'camera') => {
      setSelectedMovementId(movementId);
      setPreferredSource(initialSource);
      setView('capture');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [selectedMovementId]
  );

  const handleRecordingComplete = useCallback(
    (newSession: RecordedSession) => {
      const qualityScore = computeExerciseQualityScore(
        newSession.movementId,
        newSession.poseAnalysis,
        newSession.detectedExercise,
        newSession.stabilityPercent
      );
      const enriched: RecordedSession = {
        ...newSession,
        uid: user?.uid,
        qualityScore,
        completionStatus: newSession.completionStatus ?? 'completed',
      };
      setSessions((prev) => [enriched, ...prev]);
      setActiveSessionId(enriched.id);
      setView('review');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });

      if (isCloudSynced && user) {
        saveUserSession(user.uid, enriched).catch((err) => {
          setSessionsError(
            err instanceof Error
              ? `Saved in this session, but cloud sync failed: ${err.message}`
              : 'Could not sync this session to Firestore.'
          );
        });
      }
    },
    [isCloudSynced, user]
  );

  const handleUpdateSession = useCallback(
    (updated: RecordedSession) => {
      const enriched: RecordedSession = {
        ...updated,
        uid: user?.uid ?? updated.uid,
      };
      setSessions((prev) =>
        prev.map((s) => (s.id === enriched.id ? enriched : s))
      );

      if (isCloudSynced && user) {
        saveUserSession(user.uid, enriched).catch(() => {
          // Non-blocking retry on next edit
        });
      }
    },
    [isCloudSynced, user]
  );

  const handleDeleteSession = useCallback(
    (id: string) => {
      setSessions((prev) => {
        const target = prev.find((s) => s.id === id);
        if (target?.videoUrl) {
          URL.revokeObjectURL(target.videoUrl);
        }
        return prev.filter((s) => s.id !== id);
      });
      if (activeSessionId === id) {
        setActiveSessionId(null);
        setView('sessions');
      }
      if (isCloudSynced && user) {
        deleteUserSession(user.uid, id).catch((err) => {
          setSessionsError(
            err instanceof Error
              ? `Could not delete session from Firestore: ${err.message}`
              : 'Failed to delete session.'
          );
        });
      }
    },
    [activeSessionId, isCloudSynced, user]
  );

  const handleOpenSession = useCallback((session: RecordedSession) => {
    setSelectedMovementId(session.movementId);
    setActiveSessionId(session.id);
    setView('review');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const handleMigrateLocalSessions = useCallback(async () => {
    if (!user) return 0;
    const existingIds = new Set(sessions.map((s) => s.id));
    const count = await migrateLocalSessionsToFirestore(user.uid, existingIds);
    if (count > 0) {
      const refreshed = await fetchUserSessions(user.uid);
      setSessions(refreshed);
    }
    return count;
  }, [user, sessions]);

  const handleSaveHealthProfile = useCallback(
    async (next: HealthProfile) => {
      if (isCloudSynced && user) {
        await saveUserHealthProfile(user.uid, next);
      } else {
        saveLocalHealthProfile(next);
      }
      setHealthProfile(next);
    },
    [isCloudSynced, user]
  );

  const handleClearHealthProfile = useCallback(async () => {
    const cleared: HealthProfile = {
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
    if (isCloudSynced && user) {
      await saveUserHealthProfile(user.uid, cleared);
    } else {
      saveLocalHealthProfile(null);
    }
    setHealthProfile(null);
  }, [isCloudSynced, user]);

  const handleSaveRecoveryPlan = useCallback(
    async (next: RecoveryPlan) => {
      if (isCloudSynced && user) {
        await saveUserRecoveryPlan(user.uid, next);
      } else {
        saveLocalRecoveryPlan(next);
      }
      setRecoveryPlan(next);
    },
    [isCloudSynced, user]
  );

  const handleSaveFitnessPreferences = useCallback(
    async (next: FitnessPreferences) => {
      if (isCloudSynced && user) {
        await saveUserFitnessPreferences(user.uid, next);
      } else {
        saveLocalFitnessPreferences(next);
      }
      setFitnessPreferences(next);
    },
    [isCloudSynced, user]
  );

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F7F8F9] text-[#11161C] flex items-center justify-center p-6">
        <p className="text-sm text-[#525E6C]">Checking your account session…</p>
      </div>
    );
  }

  // Protected route gate: require authentication when Firebase is configured,
  // or allow explicit local preview only when Firebase env keys aren't set yet.
  if (!user && !isLocalPreviewMode) {
    return <AuthView />;
  }

  const displayName =
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Athlete';

  const showMobileBottomNav =
    view === 'dashboard' ||
    view === 'programs' ||
    view === 'performance' ||
    view === 'select' ||
    view === 'sessions' ||
    view === 'recovery' ||
    view === 'recovery_progress' ||
    view === 'health' ||
    view === 'profile';

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8F9] text-[#11161C]">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-[52px] md:h-16 bg-[#F7F8F9]/90 backdrop-blur-md border-b border-[#E4E8ED]">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            className="font-display text-lg font-bold tracking-tight text-[#11161C] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84A27] rounded-md"
          >
            Movement Coach
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#525E6C]"
          >
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'dashboard'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => setView('programs')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'programs'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Programs
            </button>
            <button
              type="button"
              onClick={() => setView('performance')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'performance'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Progress
            </button>
            <button
              type="button"
              onClick={() => setView('select')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'select'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Movements
            </button>
            <button
              type="button"
              onClick={() => setView('capture')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'capture'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Camera Setup
            </button>
            <button
              type="button"
              onClick={() => setView('recovery_progress')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'recovery_progress' || view === 'recovery' || view === 'health'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Recovery
            </button>
            <button
              type="button"
              onClick={() => setView('sessions')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'sessions'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Sessions
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setView('profile')}
              aria-label="Account and privacy"
              className={`min-h-[38px] md:min-h-[40px] px-3 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                view === 'profile'
                  ? 'bg-[#11161C] text-white border-[#11161C]'
                  : 'bg-white text-[#11161C] border-[#DCE1E8] hover:bg-[#F0F2F5]'
              }`}
            >
              <UserIcon className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline max-w-[120px] truncate">
                {displayName}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPreferredSource('camera');
                setView('capture');
              }}
              className="min-h-[38px] md:min-h-[40px] px-3.5 md:px-4 py-2 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Open Camera
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {view === 'dashboard' && (
          <DashboardView
            userName={displayName}
            sessions={sessions}
            healthProfile={healthProfile}
            recoveryPlan={recoveryPlan}
            loading={sessionsLoading}
            error={sessionsError}
            isCloudSynced={isCloudSynced}
            onStartWorkout={(id) => handleStartMovement(id ?? selectedMovementId, 'camera')}
            onOpenSession={handleOpenSession}
            onViewAllSessions={() => setView('sessions')}
            onOpenHealthProfile={() => setView('health')}
            onOpenRecoveryPlan={() => setView('recovery')}
          />
        )}

        {view === 'programs' && (
          <ProgramsView
            initialPreferences={fitnessPreferences}
            healthProfile={healthProfile}
            recoveryPlan={recoveryPlan}
            onSavePreferences={handleSaveFitnessPreferences}
            onStartMovement={(id) => handleStartMovement(id, 'camera')}
          />
        )}

        {view === 'performance' && (
          <PerformanceProgressView sessions={sessions} />
        )}

        {view === 'recovery_progress' && (
          <RecoveryProgressView
            healthProfile={healthProfile}
            recoveryPlan={recoveryPlan}
            sessions={sessions}
            onOpenHealthProfile={() => setView('health')}
            onOpenRecoveryPlan={() => setView('recovery')}
            onSaveRecoveryPlan={handleSaveRecoveryPlan}
          />
        )}

        {view === 'select' && (
          <MovementPickerView
            selectedMovementId={selectedMovementId}
            healthProfile={healthProfile}
            recoveryPlan={recoveryPlan}
            onStartMovement={handleStartMovement}
          />
        )}

        {view === 'capture' && (
          <CameraSetupView
            movementId={selectedMovementId}
            source={preferredSource}
            onChangeSource={setPreferredSource}
            onChangeMovement={(id) => setSelectedMovementId(id)}
            onBack={() => setView('dashboard')}
            onRecordingComplete={handleRecordingComplete}
          />
        )}

        {view === 'review' && activeSession && (
          <CoachingReviewView
            session={activeSession}
            healthProfile={healthProfile}
            recoveryPlan={recoveryPlan}
            onUpdateSession={handleUpdateSession}
            onRecordAgain={() => {
              setPreferredSource(activeSession.source);
              setView('capture');
            }}
            onChangeMovement={() => setView('select')}
          />
        )}

        {view === 'health' && (
          <HealthProfileView
            initialProfile={healthProfile}
            onSaveProfile={handleSaveHealthProfile}
            onClearProfile={handleClearHealthProfile}
          />
        )}

        {view === 'recovery' && (
          <RecoveryPlanView
            initialPlan={recoveryPlan}
            onSavePlan={handleSaveRecoveryPlan}
          />
        )}

        {view === 'sessions' && (
          <SessionsView
            sessions={sessions}
            onOpenSession={handleOpenSession}
            onDeleteSession={handleDeleteSession}
            onStartNewMovement={(id) => handleStartMovement(id, 'camera')}
          />
        )}

        {view === 'profile' && (
          <ProfileView
            localSessionCount={localSessionCount}
            cloudSessionCount={isCloudSynced ? sessions.length : 0}
            onMigrateLocalSessions={
              isCloudSynced ? handleMigrateLocalSessions : undefined
            }
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      {showMobileBottomNav && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E4E8ED] pb-safe"
        >
          <div className="grid grid-cols-4 h-14 items-center">
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                view === 'dashboard' ? 'text-[#E84A27]' : 'text-[#525E6C]'
              }`}
            >
              <LayoutDashboard className="w-5 h-5" aria-hidden="true" />
              <span>Dashboard</span>
            </button>

            <button
              type="button"
              onClick={() => setView('programs')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'programs'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Programs
            </button>
            <button
              type="button"
              onClick={() => setView('performance')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'performance'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Progress
            </button>
            <button
              type="button"
              onClick={() => setView('select')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                view === 'select' ? 'text-[#E84A27]' : 'text-[#525E6C]'
              }`}
            >
              <Compass className="w-5 h-5" aria-hidden="true" />
              <span>Movements</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPreferredSource('camera');
                setView('capture');
              }}
              className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[#525E6C] hover:text-[#11161C] transition-colors"
            >
              <Camera className="w-5 h-5" aria-hidden="true" />
              <span>Camera</span>
            </button>

            <button
              type="button"
              onClick={() => setView('recovery_progress')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'recovery_progress' || view === 'recovery' || view === 'health'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Recovery
            </button>
            <button
              type="button"
              onClick={() => setView('sessions')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                view === 'sessions' ? 'text-[#E84A27]' : 'text-[#525E6C]'
              }`}
            >
              <History className="w-5 h-5" aria-hidden="true" />
              <span>Sessions</span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MovementCoachShell />
    </AuthProvider>
  );
}
