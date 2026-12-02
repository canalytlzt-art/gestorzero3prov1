import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * Navegação principal do Gestor em grupos expansíveis (Gestor e Timer).
 * As rotas existentes não mudam; apenas a organização visual.
 */
export interface NavItem {
  label: string;
  path: string;
  testId: string;
  /** Itens internos que também marcam o grupo como ativo. */
  match?: (location: string) => boolean;
}

export interface NavGroup {
  id: string;
  label: string;
  testId: string;
  items: NavItem[];
}

const isActive = (item: NavItem, location: string) =>
  item.match ? item.match(location) : item.path === '/' ? location === '/' : location === item.path || location.startsWith(`${item.path}/`);

export function MainNav({ groups, location, onNavigate, variant }: { groups: NavGroup[]; location: string; onNavigate: (path: string) => void; variant: 'desktop' | 'mobile' }) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open || variant !== 'desktop') return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open, variant]);
  useEffect(() => setOpen(null), [location]);

  if (variant === 'mobile') {
    return (
      <nav className="border-t border-white/10 px-3 py-2 lg:hidden" aria-label="Navegação principal">
        <div className="flex gap-2">
          {groups.map((g) => {
            const active = g.items.some((i) => isActive(i, location));
            return (
              <button key={g.id} className={`z3-nav-dark flex flex-1 items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-bold`} aria-current={active ? 'page' : undefined} aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? null : g.id)} data-testid={`${g.testId}-mobile`}>
                {g.label} <ChevronDown size={14} className={open === g.id ? 'rotate-180' : ''} />
              </button>
            );
          })}
        </div>
        {open ? (
          <div className="mt-2 grid grid-cols-2 gap-1">
            {groups.find((g) => g.id === open)!.items.map((item) => (
              <button key={item.path + item.label} className="z3-nav-dark rounded-lg px-3 py-2 text-left text-xs font-semibold" aria-current={isActive(item, location) ? 'page' : undefined} onClick={() => onNavigate(item.path)} data-testid={`${item.testId}-mobile`}>
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
      </nav>
    );
  }

  return (
    <nav ref={ref} className="hidden items-center gap-1 lg:flex" aria-label="Navegação principal">
      {groups.map((g) => {
        const active = g.items.some((i) => isActive(i, location));
        const current = g.items.find((i) => isActive(i, location));
        return (
          <div key={g.id} className="relative">
            <button
              className="z3-nav-dark flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition"
              aria-current={active ? 'page' : undefined}
              aria-expanded={open === g.id}
              aria-haspopup="menu"
              onClick={() => setOpen(open === g.id ? null : g.id)}
              data-testid={g.testId}
            >
              {g.label}
              {current ? <span className="font-medium opacity-80">· {current.label}</span> : null}
              <ChevronDown size={14} className={`transition ${open === g.id ? 'rotate-180' : ''}`} />
            </button>
            {open === g.id ? (
              <div role="menu" className="absolute left-0 top-[calc(100%+8px)] z-40 min-w-[230px] rounded-2xl border border-[var(--z3-border)] bg-[var(--z3-surface)] p-1.5 text-[var(--z3-text)] shadow-[var(--z3-shadow-lg)]">
                {g.items.map((item) => {
                  const on = isActive(item, location);
                  return (
                    <button
                      key={item.path + item.label}
                      role="menuitem"
                      className={`flex w-full items-center rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${on ? 'bg-[var(--z3-select-soft)] text-[var(--z3-select-ink)]' : 'hover:bg-[var(--z3-surface-2)]'}`}
                      aria-current={on ? 'page' : undefined}
                      onClick={() => onNavigate(item.path)}
                      data-testid={item.testId}
                    >
                      {on ? <span className="mr-2 h-1.5 w-1.5 rounded-full bg-[var(--z3-select)]" aria-hidden /> : null}
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
