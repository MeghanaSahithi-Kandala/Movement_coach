import { useState } from 'react';
import { ArrowRight, Activity } from 'lucide-react';
import { MovementDefinition } from '../types/coaching';

interface MovementCardProps {
  movement: MovementDefinition;
  isSelected: boolean;
  onSelect: (movement: MovementDefinition) => void;
}

export function MovementCard({ movement, isSelected, onSelect }: MovementCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <button
      type="button"
      onClick={() => onSelect(movement)}
      className={`group text-left w-full rounded-2xl bg-white border transition-all duration-150 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84A27] focus-visible:ring-offset-2 active:scale-[0.99] ${
        isSelected
          ? 'border-[#11161C] ring-1 ring-[#11161C]'
          : 'border-[#E4E8ED] hover:border-[#BFC7D1]'
      }`}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#ECEFF3]">
        {!imgFailed ? (
          <img
            src={movement.imageUrl}
            alt={movement.imageAlt}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-center transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <div className="h-full w-full flex flex-col items-center justify-center bg-gradient-to-br from-[#ECEFF3] to-[#DCE2EA] text-[#525E6C] p-6">
            <Activity className="w-8 h-8 mb-2 stroke-[1.75]" aria-hidden="true" />
            <span className="font-display text-sm font-semibold text-[#11161C]">
              {movement.name}
            </span>
          </div>
        )}
      </div>

      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-semibold text-[#11161C] tracking-tight leading-snug">
              {movement.name}
            </h3>
            <p className="mt-1 text-xs text-[#525E6C] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
              <span>{movement.recommendedAngle}</span>
              <span aria-hidden="true">·</span>
              <span>{movement.clipLengthHint}</span>
            </p>
          </div>
          <span
            className="min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center text-[#525E6C] group-hover:text-[#E84A27] group-hover:translate-x-0.5 transition-all shrink-0"
            aria-hidden="true"
          >
            <ArrowRight className="w-4 h-4" />
          </span>
        </div>

        <p className="mt-2.5 text-sm text-[#525E6C] leading-relaxed">
          {movement.tagline}
        </p>
      </div>
    </button>
  );
}
