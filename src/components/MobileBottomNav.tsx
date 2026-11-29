export interface MobileNavItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  badge?: string | number;
}

export default function MobileBottomNav({
  items,
  activeKey,
  onSelect,
}: {
  items: MobileNavItem[];
  activeKey: string;
  onSelect: (key: string) => void;
}) {
  return (
    <nav
      aria-label="Mobile Bottom Navigation"
      className="telegram-bottom-nav pb-safe fixed inset-x-0 bottom-0 z-40 lg:hidden"
    >
      <div className="mx-auto flex max-w-md items-stretch justify-around px-1 pt-1.5">
        {items.map((item) => {
          const active = item.key === activeKey;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelect(item.key)}
              className={`relative flex min-w-0 flex-1 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition-colors ${
                active ? 'text-[#00FF88]' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-0.5 w-8 rounded-full bg-[#00FF88] shadow-[0_0_10px_rgba(0,255,136,0.9)]"
                />
              )}
              <div
                className={`relative flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                  active ? 'bg-[#00FF88]/15' : ''
                }`}
              >
                {item.icon}
                {item.badge !== undefined && Number(item.badge) > 0 && (
                  <span className="absolute -top-0.5 right-1 rounded-full bg-[#00FF88] px-1 font-mono text-[9px] font-bold text-black">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="max-w-full truncate px-1 text-[10px] font-medium tracking-tight">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
