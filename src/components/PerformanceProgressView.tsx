import { useMemo, useState } from 'react';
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
} from 'recharts';
import { Award, TrendingUp } from 'lucide-react';
import { MOVEMENTS, getMovementById } from '../data/movements';
import type { MovementId, RecordedSession } from '../types/coaching';
import { computeExerciseQualityScore } from '../utils/movementQuality';

interface PerformanceProgressViewProps {
  sessions: RecordedSession[];
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(
      new Date(iso)
    );
  } catch {
    return '';
  }
}

export function PerformanceProgressView({ sessions }: PerformanceProgressViewProps) {
  const [selectedExercise, setSelectedExercise] = useState<MovementId | 'all'>('all');

  const enriched = useMemo(() => {
    return [...sessions]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((s) => {
        const quality =
          s.qualityScore ??
          computeExerciseQualityScore(
            s.movementId,
            s.poseAnalysis,
            s.detectedExercise,
            s.stabilityPercent
          );
        return { session: s, quality };
      });
  }, [sessions]);

  const filtered = useMemo(() => {
    if (selectedExercise === 'all') return enriched;
    return enriched.filter((item) => item.session.movementId === selectedExercise);
  }, [enriched, selectedExercise]);

  const comparison = useMemo(() => {
    if (filtered.length === 0) return null;
    const first = filtered[0];
    const current = filtered[filtered.length - 1];
    const previous = filtered.length >= 2 ? filtered[filtered.length - 2] : null;
    const scored = filtered.filter((x) => x.quality.status === 'scored');
    const best =
      scored.length > 0
        ? scored.reduce((a, b) =>
            (b.quality.overallScore ?? 0) > (a.quality.overallScore ?? 0) ? b : a
          )
        : current;
    return { first, previous, current, best };
  }, [filtered]);

  const chartData = useMemo(() => {
    return filtered.slice(-15).map((item) => ({
      date: formatDate(item.session.createdAt),
      reps: item.session.repetitions ?? 0,
      quality:
        item.quality.status === 'scored' ? item.quality.overallScore ?? null : null,
      symmetry:
        item.quality.status === 'scored'
          ? item.quality.leftRightSymmetryPct ?? null
          : null,
      durationSec: Number((item.session.durationSec || 0).toFixed(1)),
    }));
  }, [filtered]);

  const insights = useMemo(() => {
    const out: string[] = [];
    if (filtered.length < 2) {
      out.push(
        'Movement data is currently insufficient for a reliable multi-session comparison. Complete another session to track trends.'
      );
      return out;
    }
    const prev = filtered[filtered.length - 2];
    const curr = filtered[filtered.length - 1];

    if (
      typeof curr.session.repetitions === 'number' &&
      typeof prev.session.repetitions === 'number'
    ) {
      const diff = curr.session.repetitions - prev.session.repetitions;
      if (diff > 0) {
        out.push(
          `Estimated repetitions changed from ${prev.session.repetitions} to ${curr.session.repetitions} (+${diff}) compared with your previous session.`
        );
      } else if (diff < 0) {
        out.push(
          `Estimated repetitions moved from ${prev.session.repetitions} to ${curr.session.repetitions} (${diff}). More reps is only progress when movement control stays steady.`
        );
      }
    }

    if (prev.quality.status === 'scored' && curr.quality.status === 'scored') {
      const qDiff = (curr.quality.overallScore ?? 0) - (prev.quality.overallScore ?? 0);
      out.push(
        qDiff > 0
          ? `Estimated movement quality increased from ${prev.quality.overallScore}/100 to ${curr.quality.overallScore}/100.`
          : qDiff < 0
          ? `Estimated movement quality shifted from ${prev.quality.overallScore}/100 to ${curr.quality.overallScore}/100 — check camera lighting, angle, or pace.`
          : `Estimated movement quality remained steady at ${curr.quality.overallScore}/100.`
      );
    } else {
      out.push(
        'One or more recent sessions had insufficient landmark visibility for a reliable quality comparison.'
      );
    }

    out.push(
      `Based on ${filtered.length} recorded session${filtered.length === 1 ? '' : 's'} using MediaPipe-derived measurements (not medical assessments).`
    );
    return out;
  }, [filtered]);

  const currentQuality = comparison?.current.quality;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-28 md:pb-14 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#E4E8ED]">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#E84A27] mb-1">
            <TrendingUp className="w-4 h-4" aria-hidden="true" />
            <span>My Performance & My Progress</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#11161C] tracking-tight">
            Performance & progress analytics
          </h1>
          <p className="mt-1 text-sm text-[#525E6C]">
            Real data from your saved sessions — movement quality scores are estimates from camera landmarks, not medical scores.
          </p>
        </div>

        <select
          aria-label="Filter by exercise"
          value={selectedExercise}
          onChange={(e) => setSelectedExercise(e.target.value as MovementId | 'all')}
          className="min-h-[42px] px-3.5 rounded-xl border border-[#DCE1E8] bg-white text-sm font-medium"
        >
          <option value="all">All exercises</option>
          {MOVEMENTS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E4E8ED] p-8 text-center text-sm text-[#525E6C]">
          No recorded sessions for this selection yet. Complete a workout to populate real movement quality scores and progress charts.
        </div>
      ) : (
        <>
          {/* Comparison cards */}
          {comparison && (
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'First recorded', item: comparison.first },
                { label: 'Previous session', item: comparison.previous },
                { label: 'Current session', item: comparison.current },
                { label: 'Best quality', item: comparison.best, isBest: true },
              ].map(({ label, item, isBest }) => (
                <div
                  key={label}
                  className="rounded-2xl bg-white border border-[#E4E8ED] p-4 space-y-1"
                >
                  <div className="flex items-center justify-between text-xs text-[#525E6C]">
                    <span>{label}</span>
                    {isBest && <Award className="w-4 h-4 text-[#E84A27]" aria-hidden="true" />}
                  </div>
                  {item ? (
                    <>
                      <p className="font-display text-2xl font-semibold text-[#11161C] tabular-nums">
                        {item.quality.status === 'scored'
                          ? `${item.quality.overallScore}/100`
                          : 'Insufficient'}
                      </p>
                      <p className="text-xs text-[#525E6C] tabular-nums">
                        {getMovementById(item.session.movementId).shortName} ·{' '}
                        {formatDate(item.session.createdAt)} ·{' '}
                        {item.session.repetitions ?? 0} reps (est.)
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-[#8A95A5] pt-1">Not enough sessions yet</p>
                  )}
                </div>
              ))}
            </section>
          )}

          {/* Component Score Breakdown */}
          {currentQuality && (
            <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[#11161C]">
                  Latest movement quality components ({getMovementById(currentQuality.exerciseType).name})
                </h2>
                <span className="text-xs text-[#525E6C]">{currentQuality.note}</span>
              </div>

              {currentQuality.status === 'insufficient_data' || !currentQuality.components ? (
                <p className="text-xs sm:text-sm text-[#9A3412] bg-[#FFF8F1] border border-[#FED7AA] rounded-xl p-3.5">
                  {currentQuality.reason}
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {[
                    { label: 'Consistency', val: currentQuality.components.consistency },
                    { label: 'Control', val: currentQuality.components.control },
                    { label: 'Range', val: currentQuality.components.range },
                    { label: 'Symmetry', val: currentQuality.components.symmetry },
                    { label: 'Phase completion', val: currentQuality.components.phaseCompletion },
                  ].map((c) => (
                    <div key={c.label} className="rounded-xl bg-[#F7F8F9] border border-[#E4E8ED] p-3">
                      <p className="text-[11px] text-[#525E6C]">{c.label}</p>
                      <p className="font-display text-xl font-semibold text-[#11161C] tabular-nums">
                        {c.val}/100
                      </p>
                      <div className="mt-1.5 h-1.5 rounded-full bg-[#E4E8ED] overflow-hidden">
                        <div
                          className="h-full bg-[#E84A27] rounded-full"
                          style={{ width: `${c.val}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5">
              <h2 className="font-display text-base font-semibold text-[#11161C]">
                Movement quality & symmetry trend
              </h2>
              <p className="text-xs text-[#525E6C] mb-4">Estimated from MediaPipe landmarks</p>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E8ED" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Line type="monotone" dataKey="quality" name="Quality (/100)" stroke="#E84A27" strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
                    <Line type="monotone" dataKey="symmetry" name="Symmetry (%)" stroke="#11161C" strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5">
              <h2 className="font-display text-base font-semibold text-[#11161C]">
                Session duration & repetitions
              </h2>
              <p className="text-xs text-[#525E6C] mb-4">Measured duration (s) & estimated reps</p>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4E8ED" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#525E6C' }} axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Bar dataKey="durationSec" name="Duration (s)" fill="#11161C" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="reps" name="Est. reps" fill="#E84A27" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Honest Insights */}
          <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-2.5">
            <h2 className="font-display text-base font-semibold text-[#11161C]">
              Measured improvement insights
            </h2>
            <ul className="space-y-1.5 text-xs sm:text-sm text-[#525E6C] list-disc pl-5">
              {insights.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
