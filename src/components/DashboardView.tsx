import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  Activity,
  ArrowRight,
  Calendar,
  ClipboardList,
  Clock,
  HeartPulse,
  Sparkles,
  TrendingUp,
  Video,
} from 'lucide-react';
import { getMovementById } from '../data/movements';
import type {
  HealthProfile,
  MovementId,
  RecordedSession,
  RecoveryPlan,
} from '../types/coaching';

interface DashboardViewProps {
  userName: string;
  sessions: RecordedSession[];
  healthProfile: HealthProfile | null;
  recoveryPlan: RecoveryPlan | null;
  loading: boolean;
  error?: string;
  isCloudSynced: boolean;
  onStartWorkout: (movementId?: MovementId) => void;
  onOpenSession: (session: RecordedSession) => void;
  onViewAllSessions: () => void;
  onOpenHealthProfile: () => void;
  onOpenRecoveryPlan: () => void;
}

const CHART_COLORS = ['#E84A27', '#11161C', '#157F55', '#4B6B94', '#94A3B8'];

function formatDuration(totalSec: number): string {
  if (totalSec < 60) {
    return `${Math.round(totalSec)}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = Math.round(totalSec % 60);
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function DashboardView({
  userName,
  sessions,
  healthProfile,
  recoveryPlan,
  loading,
  error,
  isCloudSynced,
  onStartWorkout,
  onOpenSession,
  onViewAllSessions,
  onOpenHealthProfile,
  onOpenRecoveryPlan,
}: DashboardViewProps) {
  const stats = useMemo(() => {
    const completed = sessions.filter(
      (s) => (s.completionStatus ?? 'completed') === 'completed'
    );
    const totalDurationSec = completed.reduce(
      (sum, s) => sum + (Number.isFinite(s.durationSec) ? s.durationSec : 0),
      0
    );

    const byMovement = new Map<MovementId, number>();
    for (const s of completed) {
      byMovement.set(s.movementId, (byMovement.get(s.movementId) ?? 0) + 1);
    }

    const exerciseBreakdown = Array.from(byMovement.entries())
      .map(([id, count]) => ({
        movementId: id,
        name: getMovementById(id).shortName,
        count,
      }))
      .sort((a, b) => b.count - a.count);

    const topExercise = exerciseBreakdown[0] ?? null;

    // Weekly activity (last 7 calendar days)
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const weeklyData: Array<{ day: string; workouts: number; minutes: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dayKey = d.toISOString().slice(0, 10);
      const daySessions = completed.filter(
        (s) => s.createdAt && s.createdAt.slice(0, 10) === dayKey
      );
      weeklyData.push({
        day: new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(d),
        workouts: daySessions.length,
        minutes: Number(
          (
            daySessions.reduce((sum, s) => sum + (s.durationSec || 0), 0) / 60
          ).toFixed(2)
        ),
      });
    }

    // Progress over time (last 10 sessions chronologically: confidence & stability)
    const progressData = [...completed]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-10)
      .map((s) => ({
        date: formatShortDate(s.createdAt),
        confidence: s.poseAnalysis?.avgConfidencePercent ?? s.stabilityPercent,
        stability: s.stabilityPercent,
        exercise: getMovementById(s.movementId).shortName,
      }));

    // Recent coaching observations
    const recentObservations = completed
      .filter((s) => s.coachingFeedback?.response?.summary)
      .slice(0, 3);

    return {
      totalWorkouts: completed.length,
      totalDurationSec,
      exerciseBreakdown,
      topExercise,
      weeklyData,
      progressData,
      recentSessions: completed.slice(0, 5),
      recentObservations,
    };
  }, [sessions]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-24">
        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-8 text-center text-sm text-[#525E6C]">
          Loading your personal dashboard…
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-28 md:pb-14 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#E4E8ED]">
        <div>
          <p className="text-xs font-medium text-[#525E6C] mb-1">
            {isCloudSynced ? 'Personal dashboard · Synced to your account' : 'Local preview dashboard'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#11161C] tracking-tight">
            Welcome back, {userName}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => onStartWorkout()}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
        >
          <Video className="w-4 h-4" aria-hidden="true" />
          <span>Start Workout</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-xs sm:text-sm text-[#B42318]"
        >
          {error}
        </div>
      )}

      {/* Summary KPI Cards */}
      <section aria-label="Workout summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#525E6C]">
            <span>Total workouts</span>
            <Activity className="w-4 h-4 text-[#E84A27]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-semibold text-[#11161C] tabular-nums">
            {stats.totalWorkouts}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#525E6C]">
            <span>Total duration</span>
            <Clock className="w-4 h-4 text-[#11161C]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-semibold text-[#11161C] tabular-nums">
            {formatDuration(stats.totalDurationSec)}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#525E6C]">
            <span>Most frequent</span>
            <TrendingUp className="w-4 h-4 text-[#157F55]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-xl font-semibold text-[#11161C] truncate">
            {stats.topExercise ? stats.topExercise.name : '—'}
          </p>
          <p className="text-xs text-[#525E6C] tabular-nums">
            {stats.topExercise
              ? `${stats.topExercise.count} session${stats.topExercise.count === 1 ? '' : 's'}`
              : 'Complete a workout to see trends'}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#525E6C]">
            <span>Active days (7d)</span>
            <Calendar className="w-4 h-4 text-[#4B6B94]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-semibold text-[#11161C] tabular-nums">
            {stats.weeklyData.filter((d) => d.workouts > 0).length} / 7
          </p>
        </div>
      </section>

      {/* Health & Recovery Quick Summary */}
      <section
        aria-label="Health and recovery"
        className="rounded-2xl bg-white border border-[#E4E8ED] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
      >
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#11161C]">
            <HeartPulse className="w-4 h-4 text-[#E84A27]" aria-hidden="true" />
            <span>Health & recovery personalization</span>
          </div>
          <p className="text-xs sm:text-sm text-[#525E6C] leading-relaxed">
            {healthProfile?.consentGiven
              ? `Active health profile${
                  healthProfile.affectedBodyPart
                    ? ` (${healthProfile.affectedBodyPart}${
                        healthProfile.affectedSide !== 'none'
                          ? `, ${healthProfile.affectedSide}`
                          : ''
                      })`
                    : ''
                } · ${
                  recoveryPlan?.exercises.length ?? 0
                } prescribed exercise${
                  (recoveryPlan?.exercises.length ?? 0) === 1 ? '' : 's'
                } in My Recovery Plan.`
              : 'Optional: add recovery stage, injuries, or doctor/physiotherapist restrictions to personalize exercise guidance.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenHealthProfile}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F2F4F7] hover:bg-[#E6EAEF] text-[#11161C] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <HeartPulse className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Health Profile</span>
          </button>
          <button
            type="button"
            onClick={onOpenRecoveryPlan}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#11161C] hover:bg-[#242C36] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
            <span>My Recovery Plan</span>
          </button>
        </div>
      </section>

      {stats.totalWorkouts === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-8 sm:p-10 text-center">
          <h2 className="font-display text-lg font-semibold text-[#11161C]">
            Your dashboard is ready for your first workout
          </h2>
          <p className="mt-1.5 text-sm text-[#525E6C] max-w-md mx-auto">
            All statistics and charts reflect your real saved sessions. Start a camera workout or upload a clip to populate your personal trends.
          </p>
          <button
            type="button"
            onClick={() => onStartWorkout()}
            className="mt-5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#11161C] hover:bg-[#242C36] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
          >
            <Video className="w-4 h-4" aria-hidden="true" />
            <span>Start First Workout</span>
          </button>
        </div>
      ) : (
        <>
          {/* Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 rounded-2xl bg-white border border-[#E4E8ED] p-5">
              <h2 className="font-display text-base font-semibold text-[#11161C]">
                Weekly workout activity
              </h2>
              <p className="text-xs text-[#525E6C] mt-0.5 mb-4">
                Sessions completed over the last 7 days
              </p>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.weeklyData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E8ED" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #E4E8ED',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="workouts" name="Workouts" fill="#E84A27" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="lg:col-span-5 rounded-2xl bg-white border border-[#E4E8ED] p-5">
              <h2 className="font-display text-base font-semibold text-[#11161C]">
                Exercise breakdown
              </h2>
              <p className="text-xs text-[#525E6C] mt-0.5 mb-4">
                Distribution of completed sessions
              </p>
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={stats.exerciseBreakdown}
                      dataKey="count"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={72}
                      paddingAngle={3}
                    >
                      {stats.exerciseBreakdown.map((entry, idx) => (
                        <Cell key={entry.movementId} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #E4E8ED',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                {stats.exerciseBreakdown.map((entry, idx) => (
                  <span key={entry.movementId} className="inline-flex items-center gap-1.5 text-[#525E6C]">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                    />
                    <span className="font-medium text-[#11161C]">{entry.name}</span>
                    <span className="tabular-nums">({entry.count})</span>
                  </span>
                ))}
              </div>
            </section>
          </div>

          {/* Progress over time */}
          {stats.progressData.length >= 2 && (
            <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5">
              <h2 className="font-display text-base font-semibold text-[#11161C]">
                Tracking confidence & steadiness over time
              </h2>
              <p className="text-xs text-[#525E6C] mt-0.5 mb-4">
                Last {stats.progressData.length} completed sessions (percentage)
              </p>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={stats.progressData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E8ED" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #E4E8ED',
                        fontSize: '12px',
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="confidence"
                      name="Pose confidence (%)"
                      stroke="#E84A27"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="stability"
                      name="Camera steadiness (%)"
                      stroke="#11161C"
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}

          {/* Recent Sessions & Observations */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 rounded-2xl bg-white border border-[#E4E8ED] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E4E8ED] flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-[#11161C]">
                  Recent workouts
                </h2>
                <button
                  type="button"
                  onClick={onViewAllSessions}
                  className="text-xs font-semibold text-[#E84A27] hover:text-[#CF3D1D] inline-flex items-center gap-1"
                >
                  <span>View all</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="divide-y divide-[#E4E8ED]">
                {stats.recentSessions.map((session) => {
                  const movement = getMovementById(session.movementId);
                  return (
                    <button
                      key={session.id}
                      type="button"
                      onClick={() => onOpenSession(session)}
                      className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAFBFD] transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#11161C] truncate">
                          {movement.name}
                          {session.detectedExercise?.status === 'detected' && (
                            <span className="ml-2 text-[11px] font-medium text-[#157F55]">
                              Auto-detected
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-[#525E6C] tabular-nums">
                          {formatShortDate(session.createdAt)} · {session.durationSec.toFixed(1)}s
                          {typeof session.repetitions === 'number' && session.repetitions > 0
                            ? ` · ${session.repetitions} reps`
                            : ''}
                        </p>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#8A95A5] shrink-0" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="lg:col-span-5 rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#E84A27]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-[#11161C]">
                  Recent movement feedback
                </h2>
              </div>
              {stats.recentObservations.length === 0 ? (
                <p className="text-xs sm:text-sm text-[#525E6C]">
                  Coaching observations will appear here after you analyze a movement session.
                </p>
              ) : (
                <div className="space-y-3">
                  {stats.recentObservations.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-xl bg-[#F7F8F9] border border-[#E4E8ED] p-3.5 text-xs space-y-1"
                    >
                      <p className="font-semibold text-[#11161C]">
                        {getMovementById(s.movementId).name} · {formatShortDate(s.createdAt)}
                      </p>
                      <p className="text-[#525E6C] leading-relaxed">
                        {s.coachingFeedback?.response.summary}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
