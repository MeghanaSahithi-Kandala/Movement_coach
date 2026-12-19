import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { MOVEMENTS } from '../data/movements';
import type { MovementId, RecoveryPlan, RecoveryPlanItem } from '../types/coaching';
import { createEmptyRecoveryPlan } from '../utils/healthPersonalization';

interface RecoveryPlanViewProps {
  initialPlan: RecoveryPlan | null;
  onSavePlan: (plan: RecoveryPlan) => Promise<void>;
}

function parseList(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function RecoveryPlanView({ initialPlan, onSavePlan }: RecoveryPlanViewProps) {
  const base = initialPlan ?? createEmptyRecoveryPlan();

  const [exercises, setExercises] = useState<RecoveryPlanItem[]>(base.exercises);
  const [permittedText, setPermittedText] = useState<string>(base.permittedMovements.join('\n'));
  const [restrictedText, setRestrictedText] = useState<string>(base.restrictedMovements.join('\n'));
  const [instructions, setInstructions] = useState<string>(base.professionalInstructions);

  // New exercise inputs
  const [newTitle, setNewTitle] = useState('');
  const [newMovementId, setNewMovementId] = useState<MovementId | ''>('');
  const [newReps, setNewReps] = useState('');
  const [newDuration, setNewDuration] = useState('');
  const [newNotes, setNewNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');

  const persist = async (nextExercises: RecoveryPlanItem[]) => {
    setError('');
    setSavedNotice('');
    setSaving(true);
    try {
      await onSavePlan({
        exercises: nextExercises,
        permittedMovements: parseList(permittedText),
        restrictedMovements: parseList(restrictedText),
        professionalInstructions: instructions.trim(),
        updatedAt: new Date().toISOString(),
      });
      setSavedNotice('Recovery plan saved privately to your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save recovery plan.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddExercise = (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      setError('Enter an exercise name prescribed by your healthcare professional.');
      return;
    }
    const item: RecoveryPlanItem = {
      id: `rx_${Date.now()}`,
      title: newTitle.trim(),
      movementId: newMovementId ? (newMovementId as MovementId) : undefined,
      prescribedReps: newReps.trim() || undefined,
      prescribedDuration: newDuration.trim() || undefined,
      notes: newNotes.trim() || undefined,
      completedCount: 0,
    };
    const next = [item, ...exercises];
    setExercises(next);
    setNewTitle('');
    setNewMovementId('');
    setNewReps('');
    setNewDuration('');
    setNewNotes('');
    setError('');
  };

  const handleMarkCompleted = (id: string) => {
    setExercises((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              completedCount: (item.completedCount || 0) + 1,
              lastCompletedAt: new Date().toISOString(),
            }
          : item
      )
    );
  };

  const handleRemove = (id: string) => {
    setExercises((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-28 md:pb-14 space-y-6">
      <div className="pb-4 border-b border-[#E4E8ED]">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#E84A27] mb-1">
          <ClipboardList className="w-4 h-4" aria-hidden="true" />
          <span>Healthcare-professional guided</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#11161C] tracking-tight">
          My recovery plan
        </h1>
        <p className="mt-1 text-sm text-[#525E6C] max-w-2xl">
          Record exercises prescribed by your doctor or physiotherapist, plus permitted and restricted movements. Movement Coach treats these instructions as strict constraints and never increases intensity on its own.
        </p>
      </div>

      {/* Add prescribed exercise */}
      <form
        onSubmit={handleAddExercise}
        className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4"
      >
        <h2 className="font-display text-base font-semibold text-[#11161C]">
          Add prescribed exercise
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="rp-title" className="block text-xs font-semibold text-[#11161C] mb-1">
              Exercise name
            </label>
            <input
              id="rp-title"
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g., Assisted mini-squat"
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
            />
          </div>
          <div>
            <label htmlFor="rp-movement" className="block text-xs font-semibold text-[#11161C] mb-1">
              Linked Movement Coach pattern (optional)
            </label>
            <select
              id="rp-movement"
              value={newMovementId}
              onChange={(e) => setNewMovementId(e.target.value as MovementId | '')}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
            >
              <option value="">None / Custom</option>
              {MOVEMENTS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="rp-reps" className="block text-xs font-semibold text-[#11161C] mb-1">
              Recommended reps / sets
            </label>
            <input
              id="rp-reps"
              type="text"
              value={newReps}
              onChange={(e) => setNewReps(e.target.value)}
              placeholder="e.g., 2 × 8 slow reps"
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
            />
          </div>
          <div>
            <label htmlFor="rp-dur" className="block text-xs font-semibold text-[#11161C] mb-1">
              Duration (optional)
            </label>
            <input
              id="rp-dur"
              type="text"
              value={newDuration}
              onChange={(e) => setNewDuration(e.target.value)}
              placeholder="e.g., 5 minutes"
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
            />
          </div>
        </div>
        <div>
          <label htmlFor="rp-notes" className="block text-xs font-semibold text-[#11161C] mb-1">
            Healthcare-professional notes
          </label>
          <input
            id="rp-notes"
            type="text"
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="e.g., Stay pain-free, hold chair for balance"
            className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
          />
        </div>
        <button
          type="submit"
          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#11161C] hover:bg-[#242C36] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Add to plan</span>
        </button>
      </form>

      {/* Current Prescribed List */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4E8ED] flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#11161C]">
            Prescribed exercises
          </h2>
          <span className="text-xs text-[#525E6C] tabular-nums">
            {exercises.length} item{exercises.length === 1 ? '' : 's'}
          </span>
        </div>

        {exercises.length === 0 ? (
          <div className="p-6 text-sm text-[#525E6C] text-center">
            No prescribed exercises added yet. Add an exercise above if your doctor or physiotherapist gave you a plan.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E8ED]">
            {exercises.map((item) => (
              <div
                key={item.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#11161C]">{item.title}</p>
                  <p className="text-xs text-[#525E6C] mt-0.5 tabular-nums">
                    {[item.prescribedReps, item.prescribedDuration]
                      .filter(Boolean)
                      .join(' · ') || 'Follow your prescribed tempo'}{' '}
                    · Completed {item.completedCount}×
                  </p>
                  {item.notes && (
                    <p className="text-xs text-[#525E6C] mt-1">{item.notes}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMarkCompleted(item.id)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#ECFDF3] hover:bg-[#D1FADF] text-[#067647] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Log done</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(item.id)}
                    aria-label={`Remove ${item.title}`}
                    className="min-h-[40px] min-w-[40px] rounded-xl text-[#525E6C] hover:text-[#B42318] hover:bg-[#FEF3F2] flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Constraints */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4">
        <h2 className="font-display text-base font-semibold text-[#11161C]">
          Permitted & restricted movements
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="rp-permitted" className="block text-xs font-semibold text-[#11161C] mb-1">
              Permitted movements
            </label>
            <textarea
              id="rp-permitted"
              rows={3}
              value={permittedText}
              onChange={(e) => setPermittedText(e.target.value)}
              placeholder="e.g., walking, seated leg raises"
              className="w-full p-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
            />
          </div>
          <div>
            <label htmlFor="rp-restricted" className="block text-xs font-semibold text-[#11161C] mb-1">
              Restricted movements
            </label>
            <textarea
              id="rp-restricted"
              rows={3}
              value={restrictedText}
              onChange={(e) => setRestrictedText(e.target.value)}
              placeholder="e.g., jumping, deep squats, wrist loading"
              className="w-full p-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
            />
          </div>
        </div>
        <div>
          <label htmlFor="rp-instructions" className="block text-xs font-semibold text-[#11161C] mb-1">
            Additional healthcare-professional instructions
          </label>
          <textarea
            id="rp-instructions"
            rows={2}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Any precautions, stop criteria, or follow-up dates"
            className="w-full p-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
          />
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-4 py-3 text-xs text-[#B42318] flex items-center gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {savedNotice && (
        <div
          role="status"
          className="rounded-xl bg-[#ECFDF3] border border-[#ABEFC6] px-4 py-3 text-xs text-[#067647] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{savedNotice}</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => persist(exercises)}
          disabled={saving}
          className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
        >
          <Save className="w-4 h-4" aria-hidden="true" />
          <span>{saving ? 'Saving…' : 'Save recovery plan'}</span>
        </button>
      </div>
    </div>
  );
}
