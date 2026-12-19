import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Dumbbell,
  Save,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  EXERCISE_CATEGORY_META,
  EXERCISE_LIBRARY,
} from '../data/exerciseLibrary';
import type {
  ActivityLevel,
  EquipmentOption,
  ExerciseCategoryTag,
  FitnessExperience,
  FitnessGoal,
  FitnessPreferences,
  GenderOption,
  HealthProfile,
  MovementId,
  RecoveryPlan,
} from '../types/coaching';
import {
  createDefaultFitnessPreferences,
  generatePersonalizedWorkout,
  isExerciseEligible,
} from '../utils/recommendationEngine';

interface ProgramsViewProps {
  initialPreferences: FitnessPreferences | null;
  healthProfile: HealthProfile | null;
  recoveryPlan: RecoveryPlan | null;
  onSavePreferences: (prefs: FitnessPreferences) => Promise<void>;
  onStartMovement: (movementId: MovementId) => void;
}

const EQUIPMENT_OPTIONS: Array<{ id: EquipmentOption; label: string }> = [
  { id: 'none', label: 'No equipment' },
  { id: 'bench_chair', label: 'Sturdy chair / bench' },
  { id: 'resistance_bands', label: 'Resistance bands' },
  { id: 'dumbbells', label: 'Dumbbells' },
  { id: 'pullup_bar', label: 'Pull-up bar' },
  { id: 'full_gym', label: 'Full gym' },
];

export function ProgramsView({
  initialPreferences,
  healthProfile,
  recoveryPlan,
  onSavePreferences,
  onStartMovement,
}: ProgramsViewProps) {
  const base = initialPreferences ?? createDefaultFitnessPreferences();
  const [prefs, setPrefs] = useState<FitnessPreferences>(base);
  const [activeCategory, setActiveCategory] = useState<ExerciseCategoryTag | 'all'>('all');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const generatedPlan = useMemo(
    () => generatePersonalizedWorkout(prefs, healthProfile, recoveryPlan),
    [prefs, healthProfile, recoveryPlan]
  );

  const filteredLibrary = useMemo(() => {
    if (activeCategory === 'all') return EXERCISE_LIBRARY;
    return EXERCISE_LIBRARY.filter((ex) => ex.categories.includes(activeCategory));
  }, [activeCategory]);

  const toggleEquipment = (id: EquipmentOption) => {
    setPrefs((prev) => {
      const exists = prev.availableEquipment.includes(id);
      const next = exists
        ? prev.availableEquipment.filter((e) => e !== id)
        : [...prev.availableEquipment, id];
      return {
        ...prev,
        availableEquipment: next.length > 0 ? next : ['none'],
      };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setNotice('');
    try {
      await onSavePreferences({
        ...prefs,
        updatedAt: new Date().toISOString(),
      });
      setNotice('Preferences saved privately to your account.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-28 md:pb-14 space-y-8">
      <div className="pb-4 border-b border-[#E4E8ED]">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#E84A27] mb-1">
          <Dumbbell className="w-4 h-4" aria-hidden="true" />
          <span>Individualized programs & full exercise library</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#11161C] tracking-tight">
          Programs & exercise library
        </h1>
        <p className="mt-1 text-sm text-[#525E6C] max-w-2xl">
          Optional gender-aware collections are available alongside general fitness goals. Every user has access to the full exercise library — reps, sets, and intensity adapt to experience, goals, and medical restrictions, never fixed gender assumptions.
        </p>
      </div>

      {/* Onboarding Preferences */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[#11161C]">
            Your fitness preferences (optional)
          </h2>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#11161C] hover:bg-[#242C36] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving…' : 'Save preferences'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="pref-gender" className="block text-xs font-semibold text-[#11161C] mb-1">
              Gender (optional)
            </label>
            <select
              id="pref-gender"
              value={prefs.gender}
              onChange={(e) => setPrefs((p) => ({ ...p, gender: e.target.value as GenderOption }))}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] bg-white text-sm"
            >
              <option value="prefer_not_to_say">Prefer not to say</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-exp" className="block text-xs font-semibold text-[#11161C] mb-1">
              Experience level
            </label>
            <select
              id="pref-exp"
              value={prefs.experience}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, experience: e.target.value as FitnessExperience }))
              }
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] bg-white text-sm"
            >
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-goal" className="block text-xs font-semibold text-[#11161C] mb-1">
              Primary goal
            </label>
            <select
              id="pref-goal"
              value={prefs.goal}
              onChange={(e) => setPrefs((p) => ({ ...p, goal: e.target.value as FitnessGoal }))}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] bg-white text-sm"
            >
              <option value="general_fitness">General fitness</option>
              <option value="strength">Strength development</option>
              <option value="fat_loss_conditioning">Fat loss & conditioning</option>
              <option value="muscle_endurance">Muscle endurance</option>
              <option value="flexibility_mobility">Flexibility & mobility</option>
            </select>
          </div>

          <div>
            <label htmlFor="pref-act" className="block text-xs font-semibold text-[#11161C] mb-1">
              Activity level
            </label>
            <select
              id="pref-act"
              value={prefs.activityLevel}
              onChange={(e) =>
                setPrefs((p) => ({ ...p, activityLevel: e.target.value as ActivityLevel }))
              }
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] bg-white text-sm"
            >
              <option value="sedentary">Sedentary</option>
              <option value="light">Lightly active</option>
              <option value="moderate">Moderately active</option>
              <option value="active">Very active</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-3">
            <label htmlFor="pref-dur" className="block text-xs font-semibold text-[#11161C] mb-1">
              Preferred duration (min)
            </label>
            <input
              id="pref-dur"
              type="number"
              min={5}
              max={120}
              value={prefs.preferredDurationMin}
              onChange={(e) =>
                setPrefs((p) => ({
                  ...p,
                  preferredDurationMin: Math.max(5, Number(e.target.value) || 20),
                }))
              }
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm"
            />
          </div>

          <div className="lg:col-span-9">
            <p className="text-xs font-semibold text-[#11161C] mb-1.5">Available equipment</p>
            <div className="flex flex-wrap gap-2">
              {EQUIPMENT_OPTIONS.map((eq) => {
                const active = prefs.availableEquipment.includes(eq.id);
                return (
                  <button
                    key={eq.id}
                    type="button"
                    onClick={() => toggleEquipment(eq.id)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[#11161C] text-white border-[#11161C]'
                        : 'bg-[#F3F5F7] text-[#11161C] border-transparent hover:bg-[#E6EAEF]'
                    }`}
                  >
                    {eq.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {notice && (
          <div role="status" className="rounded-xl bg-[#ECFDF3] border border-[#ABEFC6] px-3.5 py-2 text-xs text-[#067647] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}
      </section>

      {/* Generated Personalized Workout */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E84A27]">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{generatedPlan.medicalPriorityApplied ? 'Medical restrictions prioritized' : 'Personalized workout plan'}</span>
            </div>
            <h2 className="font-display text-lg font-semibold text-[#11161C] mt-0.5">
              {generatedPlan.title}
            </h2>
            <p className="text-xs sm:text-sm text-[#525E6C] mt-0.5">{generatedPlan.summary}</p>
          </div>
        </div>

        {generatedPlan.items.length === 0 ? (
          <div className="rounded-xl bg-[#FFF8F1] border border-[#FED7AA] p-4 text-xs sm:text-sm text-[#9A3412] flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              No built-in exercises matched your current equipment and health restrictions. Please check with a doctor or physiotherapist or update your equipment preferences.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {generatedPlan.items.map((item) => (
              <div
                key={item.exercise.id}
                className="rounded-xl border border-[#E4E8ED] bg-[#FAFBFD] p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#11161C]">{item.exercise.name}</h3>
                    <p className="text-xs text-[#525E6C] tabular-nums">
                      {item.sets} · {item.reps} · Rest {item.restSec}s
                    </p>
                  </div>
                  {item.exercise.movementId && (
                    <button
                      type="button"
                      onClick={() => onStartMovement(item.exercise.movementId!)}
                      className="min-h-[34px] px-2.5 rounded-lg bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                    >
                      Practice
                    </button>
                  )}
                </div>
                <p className="text-xs text-[#525E6C] leading-relaxed">{item.exercise.instructions}</p>
                <p className="text-[11px] text-[#525E6C]">
                  <strong className="text-[#11161C]">Intensity:</strong> {item.targetIntensity} · {item.safetyNote}
                </p>
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] text-[#525E6C]">{generatedPlan.note}</p>
      </section>

      {/* Full Filterable Exercise Library */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[#11161C]">
            Full exercise library ({filteredLibrary.length})
          </h2>
          <p className="text-xs text-[#525E6C]">Open to everyone regardless of gender</p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
              activeCategory === 'all'
                ? 'bg-[#11161C] text-white border-[#11161C]'
                : 'bg-white text-[#525E6C] border-[#DCE1E8] hover:text-[#11161C]'
            }`}
          >
            All categories
          </button>
          {EXERCISE_CATEGORY_META.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                activeCategory === cat.id
                  ? 'bg-[#E84A27] text-white border-[#E84A27]'
                  : 'bg-white text-[#525E6C] border-[#DCE1E8] hover:text-[#11161C]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredLibrary.map((ex) => {
            const elig = isExerciseEligible(ex, healthProfile, recoveryPlan);
            return (
              <div
                key={ex.id}
                className="rounded-2xl bg-white border border-[#E4E8ED] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-[#11161C]">{ex.name}</h3>
                    <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[#F2F4F7] text-[#525E6C]">
                      {ex.difficulty}
                    </span>
                  </div>
                  <p className="text-xs text-[#525E6C]">{ex.targetBodyArea} · {ex.muscleGroups.join(', ')}</p>
                  <p className="text-xs text-[#525E6C] leading-relaxed">{ex.instructions}</p>
                  <p className="text-[11px] text-[#525E6C]">
                    <strong className="text-[#11161C]">Source:</strong> {ex.protocolSource}
                  </p>
                </div>

                {!elig.eligible ? (
                  <p className="text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-[#FEF3F2] border border-[#FECDCA] text-[#B42318]">
                    {elig.reason}
                  </p>
                ) : ex.movementId ? (
                  <button
                    type="button"
                    onClick={() => onStartMovement(ex.movementId!)}
                    className="w-full min-h-[38px] rounded-xl bg-[#F2F4F7] hover:bg-[#E6EAEF] text-[#11161C] text-xs font-semibold transition-colors"
                  >
                    Open in Camera Setup
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
