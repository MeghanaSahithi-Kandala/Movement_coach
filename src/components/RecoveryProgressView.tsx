import { useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  CheckCircle2,
  ClipboardList,
  HeartPulse,
  Loader2,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  HealthProfile,
  PhysioAiPlan,
  RecordedSession,
  RecoveryPlan,
} from '../types/coaching';
import { createEmptyRecoveryPlan } from '../utils/healthPersonalization';
import { generateSmartRecoveryProposal } from '../utils/recommendationEngine';

interface RecoveryProgressViewProps {
  healthProfile: HealthProfile | null;
  recoveryPlan: RecoveryPlan | null;
  sessions: RecordedSession[];
  onOpenHealthProfile: () => void;
  onOpenRecoveryPlan: () => void;
  onSaveRecoveryPlan: (plan: RecoveryPlan) => Promise<void>;
}

export function RecoveryProgressView({
  healthProfile,
  recoveryPlan,
  sessions,
  onOpenHealthProfile,
  onOpenRecoveryPlan,
  onSaveRecoveryPlan,
}: RecoveryProgressViewProps) {
  const aiPlan = recoveryPlan?.physioAiPlan;

  const [problemText, setProblemText] = useState(aiPlan?.problemDescription ?? '');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [reminderTime, setReminderTime] = useState(aiPlan?.reminderTime ?? '09:00');
  const [remindersEnabled, setRemindersEnabled] = useState(Boolean(aiPlan?.remindersEnabled));

  const proposal = useMemo(
    () => generateSmartRecoveryProposal(healthProfile, recoveryPlan),
    [healthProfile, recoveryPlan]
  );

  const adherence = useMemo(() => {
    const items = recoveryPlan?.exercises ?? [];
    const totalCompleted = items.reduce((s, i) => s + (i.completedCount || 0), 0);
    const activeItems = items.filter((i) => (i.completedCount || 0) > 0).length;
    return {
      totalItems: items.length,
      activeItems,
      totalCompleted,
    };
  }, [recoveryPlan]);

  const weeklyStats = useMemo(() => {
    const days = aiPlan?.dailyRoutine ?? [];
    const completed = days.filter((d) => d.completed).length;
    const total = days.length || 7;
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    const chartData = days.map((d) => ({
      day: d.day,
      completed: d.completed ? 1 : 0,
      remaining: d.completed ? 0 : 1,
    }));
    return { completed, total, percent, chartData };
  }, [aiPlan]);

  const symptomsHistory = useMemo(() => {
    return sessions
      .filter((s) => s.discomfortReport && s.discomfortReport.level !== 'none')
      .slice(0, 6);
  }, [sessions]);

  const persistAiPlan = async (nextAiPlan: PhysioAiPlan) => {
    const basePlan: RecoveryPlan = recoveryPlan ?? createEmptyRecoveryPlan();
    await onSaveRecoveryPlan({
      ...basePlan,
      physioAiPlan: nextAiPlan,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleGeneratePlan = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = problemText.trim();
    if (trimmed.length < 8) {
      setGenError('Please describe your physiotherapy concern in a few words.');
      return;
    }

    setGenerating(true);
    setGenError('');
    setStatusNotice('');
    try {
      const res = await fetch('/api/physio-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Send anonymous problem description only — never name, email, UID, or video
        body: JSON.stringify({ problemDescription: trimmed }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        modelName?: string;
        error?: string;
        plan?: {
          summary: string;
          safetyWarning: string;
          redFlagsToStop: string[];
          dailyRoutine: Array<{
            day: string;
            focus: string;
            exercise: string;
            repsOrDuration: string;
            reminder: string;
          }>;
          dailyReminders: string[];
          weeklyMilestone: string;
        };
      } | null;

      if (!res.ok || !data?.ok || !data.plan) {
        setGenError(
          data?.error || 'Could not generate your physiotherapy plan right now. Please try again.'
        );
        return;
      }

      const nextAiPlan: PhysioAiPlan = {
        problemDescription: trimmed,
        generatedAt: new Date().toISOString(),
        modelName: data.modelName || 'ai',
        summary: data.plan.summary,
        safetyWarning: data.plan.safetyWarning,
        redFlagsToStop: data.plan.redFlagsToStop,
        dailyRoutine: data.plan.dailyRoutine.map((d, idx) => ({
          ...d,
          id: `day_${idx + 1}`,
          completed: false,
        })),
        dailyReminders: data.plan.dailyReminders,
        weeklyMilestone: data.plan.weeklyMilestone,
        reminderTime,
        remindersEnabled,
      };

      await persistAiPlan(nextAiPlan);
      setStatusNotice(`Draft 7-day plan generated via ${nextAiPlan.modelName} and saved to your account.`);
    } catch {
      setGenError('Network error reaching the AI physiotherapy assistant.');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleDay = async (dayId: string) => {
    if (!aiPlan) return;
    const nextRoutine = aiPlan.dailyRoutine.map((d) =>
      d.id === dayId
        ? {
            ...d,
            completed: !d.completed,
            completedAt: !d.completed ? new Date().toISOString() : undefined,
          }
        : d
    );
    await persistAiPlan({
      ...aiPlan,
      dailyRoutine: nextRoutine,
    });
  };

  const handleSaveReminderSettings = async () => {
    if (!aiPlan) return;
    if (remindersEnabled && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      await Notification.requestPermission().catch(() => {});
    }
    await persistAiPlan({
      ...aiPlan,
      reminderTime,
      remindersEnabled,
    });
    setStatusNotice(`Daily reminder preference saved for ${reminderTime}.`);
  };

  const handleTestReminder = () => {
    const nextDay = aiPlan?.dailyRoutine.find((d) => !d.completed);
    const body = nextDay
      ? `${nextDay.day}: ${nextDay.exercise} (${nextDay.repsOrDuration}). ${nextDay.reminder}`
      : 'Great job completing your weekly routine! Check in with your physiotherapist.';

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('Movement Coach — Daily Recovery Reminder', { body });
      setStatusNotice('Sent a test browser notification.');
    } else {
      setStatusNotice(`Reminder preview: ${body}`);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-28 md:pb-14 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#E4E8ED]">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#11161C] tracking-tight">
            Recovery progress & AI physio planner
          </h1>
          <p className="mt-1 text-sm text-[#525E6C] max-w-2xl">
            Describe your physiotherapy concern to generate a draft 7-day gentle routine, daily reminders, and live weekly progress tracking. Always confirm plans with your doctor or physiotherapist.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onOpenHealthProfile}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#F2F4F7] hover:bg-[#E6EAEF] text-[#11161C] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <HeartPulse className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Health Profile</span>
          </button>
          <button
            type="button"
            onClick={onOpenRecoveryPlan}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#11161C] hover:bg-[#242C36] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Edit Plan</span>
          </button>
        </div>
      </div>

      {/* AI Physiotherapy Problem Analyzer */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#E84A27]">
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>Describe your physiotherapy problem</span>
        </div>

        <form onSubmit={handleGeneratePlan} className="space-y-3">
          <textarea
            rows={3}
            value={problemText}
            onChange={(e) => setProblemText(e.target.value)}
            placeholder="Example: Recovering from mild right knee stiffness after sitting long hours; doctor cleared gentle mobility only, no jumping or deep squats."
            className="w-full p-3.5 rounded-xl border border-[#DCE1E8] text-sm text-[#11161C] focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-[#525E6C]">
              Only this anonymous text is analyzed (no name, email, or videos sent).
            </p>
            <button
              type="submit"
              disabled={generating}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              {generating ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{generating ? 'Analyzing…' : 'Analyze & Build 7-Day Routine'}</span>
            </button>
          </div>
        </form>

        {genError && (
          <div role="alert" className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-xs text-[#B42318]">
            {genError}
          </div>
        )}
        {statusNotice && (
          <div role="status" className="rounded-xl bg-[#ECFDF3] border border-[#ABEFC6] px-4 py-3 text-xs text-[#067647]">
            {statusNotice}
          </div>
        )}
      </section>

      {/* Generated 7-Day Routine, Weekly Progress & Reminders */}
      {aiPlan && (
        <div className="space-y-6">
          {/* Summary & Safety Warning */}
          <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#11161C]">
                AI recovery routine analysis
              </h2>
              <span className="text-[11px] font-mono text-[#525E6C]">
                Model: {aiPlan.modelName}
              </span>
            </div>
            <p className="text-sm text-[#11161C] leading-relaxed">{aiPlan.summary}</p>
            <div className="rounded-xl bg-[#FFF8F1] border border-[#FED7AA] p-3 text-xs text-[#9A3412] flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">{aiPlan.safetyWarning}</p>
                {aiPlan.redFlagsToStop.length > 0 && (
                  <p className="mt-1">
                    <strong>Stop immediately if you notice:</strong> {aiPlan.redFlagsToStop.join(' · ')}.
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Weekly Progress Bar & Chart */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4">
              <div>
                <p className="text-xs font-medium text-[#525E6C]">Weekly routine progress</p>
                <p className="font-display text-3xl font-semibold text-[#11161C] tabular-nums mt-1">
                  {weeklyStats.completed} / {weeklyStats.total} days ({weeklyStats.percent}%)
                </p>
              </div>
              <div className="h-3 rounded-full bg-[#E4E8ED] overflow-hidden">
                <div
                  className="h-full bg-[#157F55] rounded-full transition-all duration-300"
                  style={{ width: `${weeklyStats.percent}%` }}
                />
              </div>
              <p className="text-xs text-[#525E6C]">
                <strong className="text-[#11161C]">Weekly milestone:</strong> {aiPlan.weeklyMilestone}
              </p>

              {/* Daily Reminder Settings */}
              <div className="pt-3 border-t border-[#E4E8ED] space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#11161C]">
                  <Bell className="w-4 h-4 text-[#E84A27]" aria-hidden="true" />
                  <span>Daily reminders</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="time"
                    value={reminderTime}
                    onChange={(e) => setReminderTime(e.target.value)}
                    aria-label="Daily reminder time"
                    className="min-h-[38px] px-2.5 rounded-lg border border-[#DCE1E8] text-xs"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#525E6C]">
                    <input
                      type="checkbox"
                      checked={remindersEnabled}
                      onChange={(e) => setRemindersEnabled(e.target.checked)}
                      className="accent-[#E84A27]"
                    />
                    <span>Enable</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleSaveReminderSettings}
                    className="min-h-[36px] px-3 rounded-lg bg-[#11161C] text-white text-xs font-semibold"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={handleTestReminder}
                    className="min-h-[36px] px-3 rounded-lg bg-[#F2F4F7] text-[#11161C] text-xs font-semibold"
                  >
                    Test
                  </button>
                </div>
                {aiPlan.dailyReminders.length > 0 && (
                  <ul className="text-xs text-[#525E6C] list-disc pl-4 space-y-1">
                    {aiPlan.dailyReminders.map((rem) => (
                      <li key={rem}>{rem}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-2xl bg-white border border-[#E4E8ED] p-5">
              <h3 className="font-display text-base font-semibold text-[#11161C] mb-1">
                7-Day completion chart
              </h3>
              <p className="text-xs text-[#525E6C] mb-4">
                Updates live as you mark daily exercises complete
              </p>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyStats.chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E8ED" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 1]} ticks={[0, 1]} tick={{ fontSize: 11, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Bar dataKey="completed" name="Completed" stackId="a" fill="#157F55" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="remaining" name="Remaining" stackId="a" fill="#E4E8ED" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* Daily Checklist */}
          <section className="rounded-2xl bg-white border border-[#E4E8ED] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4E8ED] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#11161C]">
                Daily workout routine checklist
              </h2>
              <span className="text-xs text-[#525E6C] tabular-nums">
                {weeklyStats.completed} of {weeklyStats.total} done
              </span>
            </div>
            <div className="divide-y divide-[#E4E8ED]">
              {aiPlan.dailyRoutine.map((item) => (
                <div
                  key={item.id}
                  className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    item.completed ? 'bg-[#F6FEF9]' : 'bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono font-semibold text-[#E84A27]">
                        {item.day}
                      </span>
                      <span className="text-sm font-semibold text-[#11161C]">
                        {item.exercise}
                      </span>
                      <span className="text-xs text-[#525E6C]">
                        ({item.focus}) · {item.repsOrDuration}
                      </span>
                    </div>
                    <p className="text-xs text-[#525E6C]">Reminder: {item.reminder}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleDay(item.id)}
                    className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      item.completed
                        ? 'bg-[#157F55] text-white'
                        : 'bg-[#F2F4F7] hover:bg-[#E6EAEF] text-[#11161C]'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>{item.completed ? 'Completed' : 'Mark done'}</span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* 4 Explicitly Separated Status Concepts */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#525E6C]">
            1. Exercise performance
          </p>
          <p className="mt-1.5 font-display text-2xl font-semibold text-[#11161C] tabular-nums">
            {sessions.length}
          </p>
          <p className="text-xs text-[#525E6C]">Recorded sessions</p>
        </div>

        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#525E6C]">
            2. Plan adherence
          </p>
          <p className="mt-1.5 font-display text-2xl font-semibold text-[#11161C] tabular-nums">
            {adherence.totalCompleted}×
          </p>
          <p className="text-xs text-[#525E6C]">
            {adherence.activeItems} / {adherence.totalItems} prescribed items logged
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#525E6C]">
            3. Reported symptoms
          </p>
          <p className="mt-1.5 font-display text-2xl font-semibold text-[#11161C] tabular-nums">
            {symptomsHistory.length}
          </p>
          <p className="text-xs text-[#525E6C]">Sessions with discomfort noted</p>
        </div>

        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#525E6C]">
            4. Medical recovery status
          </p>
          <p className="mt-1.5 text-sm font-semibold text-[#11161C]">
            {healthProfile?.consentGiven
              ? healthProfile.medicalClearanceStatus.replace(/_/g, ' ')
              : 'Not disclosed'}
          </p>
          <p className="text-xs text-[#525E6C]">Confirmed only by you / clinician</p>
        </div>
      </section>

      {/* Library-Based Recovery Proposal */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#E84A27]">
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>Reviewed Library Safety Check</span>
        </div>
        <h2 className="font-display text-base font-semibold text-[#11161C]">
          {proposal.headline}
        </h2>
        <p className="text-xs sm:text-sm text-[#525E6C] leading-relaxed">{proposal.message}</p>
      </section>

      {/* Symptom / Discomfort History */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-3">
        <h2 className="font-display text-base font-semibold text-[#11161C]">
          User-reported discomfort history
        </h2>
        {symptomsHistory.length === 0 ? (
          <p className="text-xs sm:text-sm text-[#525E6C]">
            No discomfort events reported in your saved sessions.
          </p>
        ) : (
          <div className="space-y-2">
            {symptomsHistory.map((s) => (
              <div
                key={s.id}
                className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] p-3 text-xs text-[#B42318]"
              >
                <strong className="capitalize">{s.discomfortReport?.level} discomfort</strong> —{' '}
                {s.exerciseName || s.movementId}
                {s.discomfortReport?.symptoms?.length
                  ? ` (${s.discomfortReport.symptoms.join(', ')})`
                  : ''}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
