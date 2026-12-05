import { useEffect, useState } from 'react';
import { Type } from 'lucide-react';
import {
  readUiTextScale,
  setUiTextScale,
  subscribeUiTextScale,
  TEXT_SCALE_OPTIONS,
  UiTextScale,
} from '../lib/textScale';

export default function TextSizeControl({ compact = false }: { compact?: boolean }) {
  const [scale, setScale] = useState<UiTextScale>(() => readUiTextScale());

  useEffect(() => {
    return subscribeUiTextScale((next) => setScale(next));
  }, []);

  function cycleNext() {
    const idx = TEXT_SCALE_OPTIONS.findIndex((o) => o.key === scale);
    const next = TEXT_SCALE_OPTIONS[(idx + 1) % TEXT_SCALE_OPTIONS.length];
    setUiTextScale(next.key);
  }

  if (compact) {
    const active = TEXT_SCALE_OPTIONS.find((o) => o.key === scale) ?? TEXT_SCALE_OPTIONS[1];
    return (
      <button
        type="button"
        onClick={cycleNext}
        title={`UI Text Size: ${active.label} (tap to adjust)`}
        aria-label={`Adjust UI text size (currently ${active.label})`}
        className="inline-flex h-9 shrink-0 touch-manipulation items-center gap-1 rounded-xl border border-white/15 bg-white/[0.04] px-2.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-[#00FF88]/50 hover:text-[#00FF88]"
      >
        <Type className="h-3.5 w-3.5 text-[#00FF88]" />
        <span className="font-mono">{active.shortLabel}</span>
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Adjust UI Text Size"
      className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-white/15 bg-black/60 p-1"
    >
      <span className="hidden items-center gap-1 px-2 text-xs text-zinc-400 sm:inline-flex">
        <Type className="h-3.5 w-3.5 text-[#00FF88]" /> Text
      </span>
      {TEXT_SCALE_OPTIONS.map((opt) => {
        const active = opt.key === scale;
        return (
          <button
            key={opt.key}
            type="button"
            onClick={() => setUiTextScale(opt.key)}
            title={`Switch text size to ${opt.label}`}
            className={`touch-manipulation rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
              active
                ? 'bg-[#00FF88] text-black'
                : 'text-zinc-400 hover:bg-white/[0.05] hover:text-white'
            }`}
          >
            {opt.shortLabel}
          </button>
        );
      })}
    </div>
  );
}
