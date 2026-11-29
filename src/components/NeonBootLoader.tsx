export default function NeonBootLoader({
  label = 'Loading Ultimate Bot...',
  sublabel = 'Preparing your workspace',
  compact = false,
}: {
  label?: string;
  sublabel?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center bg-[#000000] text-center ${
        compact ? 'py-16' : 'min-h-screen px-6'
      }`}
      role="status"
      aria-live="polite"
    >
      <div className="glass-card relative flex flex-col items-center rounded-2xl px-10 py-9">
        <div className="relative flex h-24 w-24 items-center justify-center">
          {/* Outer Orbital Neon Ring */}
          <svg
            viewBox="0 0 100 100"
            className="animate-orbit absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <circle
              cx="50"
              cy="50"
              r="46"
              fill="none"
              stroke="rgba(0,255,136,0.16)"
              strokeWidth="2"
            />
            <path
              d="M50 4 A46 46 0 0 1 94 36"
              fill="none"
              stroke="#00FF88"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>

          {/* Inner Counter Ring */}
          <svg
            viewBox="0 0 100 100"
            className="animate-orbit-reverse absolute inset-2 h-20 w-20"
            aria-hidden="true"
          >
            <path
              d="M16 50 A34 34 0 0 0 50 84"
              fill="none"
              stroke="#00A3FF"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>

          <img
            src="/icon.svg"
            alt="Ultimate Bot"
            className="relative z-10 h-11 w-11 rounded-xl shadow-[0_0_24px_rgba(0,255,136,0.35)]"
          />
        </div>

        <p className="mt-5 font-display text-sm font-semibold tracking-wide text-white">{label}</p>
        <p className="mt-1 text-xs text-zinc-400">{sublabel}</p>

        <div className="mt-4 h-1 w-44 overflow-hidden rounded-full bg-zinc-900">
          <div className="animate-shimmer h-full w-1/2 rounded-full bg-gradient-to-r from-transparent via-[#00FF88] to-transparent" />
        </div>
      </div>
    </div>
  );
}
