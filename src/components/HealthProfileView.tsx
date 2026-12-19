import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  HeartPulse,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { MOVEMENTS } from '../data/movements';
import type {
  AffectedSide,
  HealthConditionCategory,
  HealthProfile,
  MedicalClearanceStatus,
  MovementId,
  RecoveryStage,
} from '../types/coaching';
import {
  createEmptyHealthProfile,
  HEALTH_CATEGORY_OPTIONS,
} from '../utils/healthPersonalization';

interface HealthProfileViewProps {
  initialProfile: HealthProfile | null;
  onSaveProfile: (profile: HealthProfile) => Promise<void>;
  onClearProfile?: () => Promise<void>;
}

function parseList(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function HealthProfileView({
  initialProfile,
  onSaveProfile,
  onClearProfile,
}: HealthProfileViewProps) {
  const base = initialProfile ?? createEmptyHealthProfile();

  const [consentGiven, setConsentGiven] = useState<boolean>(base.consentGiven);
  const [age, setAge] = useState<string>(base.age ? String(base.age) : '');
  const [heightCm, setHeightCm] = useState<string>(base.heightCm ? String(base.heightCm) : '');
  const [weightKg, setWeightKg] = useState<string>(base.weightKg ? String(base.weightKg) : '');
  const [categories, setCategories] = useState<HealthConditionCategory[]>(
    base.categories.length > 0 ? base.categories : ['none']
  );
  const [affectedBodyPart, setAffectedBodyPart] = useState<string>(base.affectedBodyPart);
  const [affectedSide, setAffectedSide] = useState<AffectedSide>(base.affectedSide);
  const [injuryOrSurgeryDate, setInjuryOrSurgeryDate] = useState<string>(
    base.injuryOrSurgeryDate ?? ''
  );
  const [recoveryStage, setRecoveryStage] = useState<RecoveryStage>(base.recoveryStage);
  const [mobilityLimitations, setMobilityLimitations] = useState<string>(base.mobilityLimitations);
  const [medicalClearanceStatus, setMedicalClearanceStatus] = useState<MedicalClearanceStatus>(
    base.medicalClearanceStatus
  );
  const [approvedMovements, setApprovedMovements] = useState<MovementId[]>(
    base.approvedMovements
  );
  const [restrictedText, setRestrictedText] = useState<string>(
    base.restrictedMovements.join('\n')
  );
  const [professionalInstructions, setProfessionalInstructions] = useState<string>(
    base.professionalInstructions
  );

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');

  const toggleCategory = (id: HealthConditionCategory) => {
    setCategories((prev) => {
      if (id === 'none') return ['none'];
      const withoutNone = prev.filter((c) => c !== 'none');
      if (withoutNone.includes(id)) {
        const next = withoutNone.filter((c) => c !== id);
        return next.length > 0 ? next : ['none'];
      }
      return [...withoutNone, id];
    });
  };

  const toggleApprovedMovement = (id: MovementId) => {
    setApprovedMovements((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedNotice('');

    if (!consentGiven) {
      setError('Please confirm consent before saving optional health information.');
      return;
    }

    const nextProfile: HealthProfile = {
      consentGiven: true,
      consentTimestamp: base.consentTimestamp ?? new Date().toISOString(),
      age: age.trim() ? Number(age) : undefined,
      heightCm: heightCm.trim() ? Number(heightCm) : undefined,
      weightKg: weightKg.trim() ? Number(weightKg) : undefined,
      categories,
      affectedBodyPart: affectedBodyPart.trim(),
      affectedSide,
      injuryOrSurgeryDate: injuryOrSurgeryDate.trim() || undefined,
      recoveryStage,
      mobilityLimitations: mobilityLimitations.trim(),
      medicalClearanceStatus,
      approvedMovements,
      restrictedMovements: parseList(restrictedText),
      professionalInstructions: professionalInstructions.trim(),
      updatedAt: new Date().toISOString(),
    };

    setSaving(true);
    try {
      await onSaveProfile(nextProfile);
      setSavedNotice('Health profile saved privately to your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save health profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (!onClearProfile) return;
    setSaving(true);
    setError('');
    setSavedNotice('');
    try {
      await onClearProfile();
      setConsentGiven(false);
      setCategories(['none']);
      setAffectedBodyPart('');
      setAffectedSide('none');
      setInjuryOrSurgeryDate('');
      setRecoveryStage('not_applicable');
      setMobilityLimitations('');
      setMedicalClearanceStatus('not_specified');
      setApprovedMovements([]);
      setRestrictedText('');
      setProfessionalInstructions('');
      setSavedNotice('Optional health profile removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear health profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-28 md:pb-14 space-y-6">
      <div className="pb-4 border-b border-[#E4E8ED]">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#E84A27] mb-1">
          <HeartPulse className="w-4 h-4" aria-hidden="true" />
          <span>Optional & consent-based</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#11161C] tracking-tight">
          Health & recovery profile
        </h1>
        <p className="mt-1 text-sm text-[#525E6C] max-w-2xl">
          Share only what helps Movement Coach respect your limitations and prescribed recovery plan. You can skip this completely and still use general fitness coaching.
        </p>
      </div>

      {/* Privacy notice */}
      <div className="rounded-2xl bg-[#ECFDF3] border border-[#ABEFC6] p-4 flex items-start gap-3 text-xs sm:text-sm text-[#065F46]">
        <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>Private to your account:</strong> Your health profile is stored strictly under your own Firebase UID and is <strong>never</strong> sent to Adaption Labs or third-party AI services.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Consent Toggle */}
        <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={consentGiven}
              onChange={(e) => setConsentGiven(e.target.checked)}
              className="mt-1 h-4 w-4 rounded accent-[#E84A27]"
            />
            <span className="text-xs sm:text-sm text-[#11161C] leading-relaxed">
              I voluntarily choose to save optional health and recovery details in my private account so Movement Coach can apply my recorded movement restrictions. I understand Movement Coach is not a medical device and does not replace a doctor or physiotherapist.
            </span>
          </label>
        </section>

        {/* Categories */}
        <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#11161C]">
            Current focus or limitation categories
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {HEALTH_CATEGORY_OPTIONS.map((opt) => {
              const selected = categories.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleCategory(opt.id)}
                  className={`p-3.5 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'bg-[#FFF5F2] border-[#E84A27] text-[#11161C]'
                      : 'bg-[#FAFBFD] border-[#E4E8ED] text-[#11161C] hover:border-[#CBD5E1]'
                  }`}
                >
                  <p className="text-sm font-semibold">{opt.label}</p>
                  <p className="text-xs text-[#525E6C] mt-0.5">{opt.description}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Details */}
        <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#11161C]">
            Recovery details (optional)
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="hp-age" className="block text-xs font-semibold text-[#11161C] mb-1">
                Age
              </label>
              <input
                id="hp-age"
                type="number"
                min={10}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="Optional"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
              />
            </div>
            <div>
              <label htmlFor="hp-height" className="block text-xs font-semibold text-[#11161C] mb-1">
                Height (cm)
              </label>
              <input
                id="hp-height"
                type="number"
                min={50}
                max={260}
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
                placeholder="Optional"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
              />
            </div>
            <div>
              <label htmlFor="hp-weight" className="block text-xs font-semibold text-[#11161C] mb-1">
                Weight (kg)
              </label>
              <input
                id="hp-weight"
                type="number"
                min={20}
                max={300}
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="Optional"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="hp-body-part" className="block text-xs font-semibold text-[#11161C] mb-1">
                Affected body part
              </label>
              <input
                id="hp-body-part"
                type="text"
                value={affectedBodyPart}
                onChange={(e) => setAffectedBodyPart(e.target.value)}
                placeholder="e.g., Wrist, Knee, Ankle"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
              />
            </div>

            <div>
              <label htmlFor="hp-side" className="block text-xs font-semibold text-[#11161C] mb-1">
                Affected side
              </label>
              <select
                id="hp-side"
                value={affectedSide}
                onChange={(e) => setAffectedSide(e.target.value as AffectedSide)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
              >
                <option value="none">Not applicable</option>
                <option value="left">Left side</option>
                <option value="right">Right side</option>
                <option value="both">Both sides</option>
              </select>
            </div>

            <div>
              <label htmlFor="hp-date" className="block text-xs font-semibold text-[#11161C] mb-1">
                Injury or surgery date
              </label>
              <input
                id="hp-date"
                type="date"
                value={injuryOrSurgeryDate}
                onChange={(e) => setInjuryOrSurgeryDate(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="hp-stage" className="block text-xs font-semibold text-[#11161C] mb-1">
                Current recovery stage
              </label>
              <select
                id="hp-stage"
                value={recoveryStage}
                onChange={(e) => setRecoveryStage(e.target.value as RecoveryStage)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
              >
                <option value="not_applicable">Not applicable</option>
                <option value="acute">Acute / early protection</option>
                <option value="early_recovery">Early recovery</option>
                <option value="mid_recovery">Mid recovery</option>
                <option value="return_to_activity">Return to activity</option>
                <option value="maintenance">Maintenance / ongoing management</option>
              </select>
            </div>

            <div>
              <label htmlFor="hp-clearance" className="block text-xs font-semibold text-[#11161C] mb-1">
                Medical clearance status
              </label>
              <select
                id="hp-clearance"
                value={medicalClearanceStatus}
                onChange={(e) =>
                  setMedicalClearanceStatus(e.target.value as MedicalClearanceStatus)
                }
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
              >
                <option value="not_specified">Not specified</option>
                <option value="cleared_full">Cleared for regular activity</option>
                <option value="cleared_modified">Cleared for modified exercises only</option>
                <option value="restricted_pending_clearance">
                  Restricted — awaiting professional clearance
                </option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="hp-mobility" className="block text-xs font-semibold text-[#11161C] mb-1">
              Mobility limitations (optional)
            </label>
            <input
              id="hp-mobility"
              type="text"
              value={mobilityLimitations}
              onChange={(e) => setMobilityLimitations(e.target.value)}
              placeholder="e.g., Avoid kneeling, limited overhead reach"
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
            />
          </div>
        </section>

        {/* Approved & Restricted Movements */}
        <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#11161C]">
              Approved & restricted movements
            </h2>
            <p className="text-xs text-[#525E6C] mt-0.5">
              Movement Coach will never override restrictions set by your doctor or physiotherapist.
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold text-[#11161C] mb-2">
              Approved movements (leave unselected if no specific list applies)
            </p>
            <div className="flex flex-wrap gap-2">
              {MOVEMENTS.map((m) => {
                const active = approvedMovements.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleApprovedMovement(m.id)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[#157F55] text-white border-[#157F55]'
                        : 'bg-[#F3F5F7] text-[#11161C] border-transparent hover:bg-[#E6EAEF]'
                    }`}
                  >
                    {m.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="hp-restricted" className="block text-xs font-semibold text-[#11161C] mb-1">
              Restricted movements (one per line or comma-separated)
            </label>
            <textarea
              id="hp-restricted"
              rows={3}
              value={restrictedText}
              onChange={(e) => setRestrictedText(e.target.value)}
              placeholder="e.g., jumping, deep squats, unsupported wrist loading, running"
              className="w-full p-3 rounded-xl border border-[#DCE1E8] text-sm focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
            />
          </div>

          <div>
            <label htmlFor="hp-instructions" className="block text-xs font-semibold text-[#11161C] mb-1">
              Doctor or physiotherapist instructions
            </label>
            <textarea
              id="hp-instructions"
              rows={3}
              value={professionalInstructions}
              onChange={(e) => setProfessionalInstructions(e.target.value)}
              placeholder="e.g., Partial weight-bearing only, keep knee bend comfortable, stop if swelling increases"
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

        <div className="flex flex-wrap items-center justify-between gap-3">
          {onClearProfile && initialProfile?.consentGiven ? (
            <button
              type="button"
              onClick={handleClear}
              disabled={saving}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-[#FEF3F2] border border-[#E4E8ED] text-[#B42318] text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Remove health data</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{saving ? 'Saving…' : 'Save health profile'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
