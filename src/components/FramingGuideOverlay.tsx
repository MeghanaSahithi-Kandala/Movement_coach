interface FramingGuideOverlayProps {
  visible: boolean;
  angleLabel: string;
}

export function FramingGuideOverlay({ visible, angleLabel }: FramingGuideOverlayProps) {
  if (!visible) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 select-none"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 360 480"
        preserveAspectRatio="none"
        className="w-full h-full"
      >
        {/* Corner framing brackets keeping full body comfortably inside */}
        <g stroke="rgba(255,255,255,0.6)" strokeWidth="1.5" fill="none">
          {/* Top-left */}
          <path d="M 32 58 L 32 36 L 54 36" />
          {/* Top-right */}
          <path d="M 328 58 L 328 36 L 306 36" />
          {/* Bottom-left */}
          <path d="M 32 414 L 32 436 L 54 436" />
          {/* Bottom-right */}
          <path d="M 328 414 L 328 436 L 306 436" />
        </g>

        {/* Top headroom guide line */}
        <line
          x1="44"
          y1="56"
          x2="316"
          y2="56"
          stroke="rgba(255,255,255,0.34)"
          strokeWidth="1"
          strokeDasharray="4 5"
        />

        {/* Bottom foot placement floor line */}
        <line
          x1="44"
          y1="416"
          x2="316"
          y2="416"
          stroke="rgba(232,74,39,0.75)"
          strokeWidth="1.5"
          strokeDasharray="6 4"
        />

        {/* Subtle center vertical plumb reference */}
        <line
          x1="180"
          y1="70"
          x2="180"
          y2="404"
          stroke="rgba(255,255,255,0.2)"
          strokeWidth="1"
          strokeDasharray="3 6"
        />

        {/* Level horizon center ticks */}
        <line
          x1="158"
          y1="240"
          x2="170"
          y2="240"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="1.2"
        />
        <line
          x1="190"
          y1="240"
          x2="202"
          y2="240"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="1.2"
        />
      </svg>

      {/* Clean unobtrusive zone labels inside scrims */}
      <div className="absolute top-[11%] left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-black/50 text-[11px] font-medium text-white/90 whitespace-nowrap">
        Keep head below line
      </div>

      <div className="absolute bottom-[13%] left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-black/55 text-[11px] font-medium text-white/90 whitespace-nowrap">
        Keep feet above line · {angleLabel}
      </div>
    </div>
  );
}
