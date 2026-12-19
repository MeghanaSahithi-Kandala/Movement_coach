import { Video, Upload, ShieldAlert, PlayCircle } from 'lucide-react';
import { MOVEMENTS } from '../data/movements';
import {
  HealthProfile,
  MovementDefinition,
  MovementId,
  PreviewSource,
  RecoveryPlan,
} from '../types/coaching';
import { assessMovementSafety } from '../utils/healthPersonalization';
import { MovementCard } from './MovementCard';

interface MovementPickerViewProps {
  selectedMovementId: MovementId;
  healthProfile?: HealthProfile | null;
  recoveryPlan?: RecoveryPlan | null;
  onStartMovement: (movementId: MovementId, initialSource?: PreviewSource) => void;
}

export function MovementPickerView({
  selectedMovementId,
  healthProfile = null,
  recoveryPlan = null,
  onStartMovement,
}: MovementPickerViewProps) {
  const handleSelect = (movement: MovementDefinition) => {
    onStartMovement(movement.id, 'camera');
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-28 md:pb-14">
      {/* Editorial Hero Header */}
      <section className="max-w-3xl">
        <p className="text-xs font-medium text-[#525E6C] mb-2">
          Movement coaching · Live camera, uploaded video, or sample clip
        </p>
        <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-semibold tracking-tight text-[#11161C] leading-[1.12] [text-wrap:balance]">
          Choose a movement to review your form
        </h1>
        <p className="mt-3 text-base text-[#525E6C] leading-relaxed max-w-2xl">
          Pick a movement pattern, then choose to use your live camera, upload a recorded video from your phone or computer, or try the sample clip.
        </p>

        {/* Two primary choices + sample demo for desktop & mobile */}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onStartMovement(selectedMovementId, 'camera')}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84A27] focus-visible:ring-offset-2"
          >
            <Video className="w-4 h-4" aria-hidden="true" />
            <span>Use Live Camera</span>
          </button>

          <button
            type="button"
            onClick={() => onStartMovement(selectedMovementId, 'upload')}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#11161C] hover:bg-[#242C36] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#11161C] focus-visible:ring-offset-2"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>Upload a Recorded Video</span>
          </button>

          <button
            type="button"
            onClick={() => onStartMovement(selectedMovementId, 'sample')}
            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-white hover:bg-[#F0F2F5] text-[#11161C] border border-[#DCE1E8] text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#11161C] focus-visible:ring-offset-2"
          >
            <PlayCircle className="w-4 h-4 text-[#525E6C]" aria-hidden="true" />
            <span>Try Sample Video</span>
          </button>
        </div>
      </section>

      {/* Movement Grid */}
      <section aria-label="Movement options" className="mt-8 sm:mt-10">
        <div className="flex items-baseline justify-between gap-4 pb-3 border-b border-[#E4E8ED]">
          <h2 className="font-display text-lg font-semibold text-[#11161C]">
            Select movement
          </h2>
          <span className="text-xs text-[#525E6C] tabular-nums">
            5 patterns available
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {MOVEMENTS.map((movement) => {
            const safety = assessMovementSafety(movement.id, healthProfile, recoveryPlan);
            return (
              <div key={movement.id} className="space-y-2">
                <MovementCard
                  movement={movement}
                  isSelected={movement.id === selectedMovementId}
                  onSelect={handleSelect}
                />
                {safety.status !== 'permitted' && (
                  <p
                    className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg border ${
                      safety.status === 'restricted'
                        ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                        : 'bg-[#FFF8F1] border-[#FED7AA] text-[#9A3412]'
                    }`}
                  >
                    {safety.headline}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Clear non-medical coaching notice */}
      <section
        aria-label="Coaching scope notice"
        className="mt-10 pt-6 border-t border-[#E4E8ED] flex items-start gap-3 text-xs sm:text-sm text-[#525E6C] max-w-3xl"
      >
        <ShieldAlert className="w-4 h-4 text-[#525E6C] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong className="font-semibold text-[#11161C]">Coaching guidance only.</strong>{' '}
          Movement Coach supports movement practice and visual form awareness. It does not provide medical advice, clinical screening, or injury diagnosis. Stop any exercise that causes pain.
        </p>
      </section>
    </div>
  );
}
