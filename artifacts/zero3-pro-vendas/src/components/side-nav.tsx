import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Menu, Pin, PinOff, X } from 'lucide-react';

/**
 * Menu lateral do Gestor e do Timer (29/12/2026).
 * - Computador (lg+): escondido por padrão (29/12/2026). Abre ao levar o mouse à borda esquerda ou pela setinha;
 *   fecha ao tirar o mouse. O alfinete deixa o menu fixo (lembrado neste navegador).
 * - Grupos (Gestor, Timer, Treino dos alunos) abrem e fecham ao clicar; o grupo da tela atual começa aberto.
 * - Celular e tablet: abre na frente (gaveta), pelo botão ☰ ou arrastando a partir da borda esquerda; fecha
 *   arrastando para a esquerda, tocando fora, com Esc ou ao escolher uma área.
 * As rotas não mudam: é só a organização da navegação.
 */
export interface SideItem {
  label: string;
  path: string;
  testId: string;
  icon: LucideIcon;
  /** Itens internos que também marcam o item como ativo. */
  match?: (location: string) => boolean;
  /** Abre em outra aba (TV, login do aluno). */
  external?: boolean;
}

export interface SideGroup {
  id: string;
  label: string;
  items: SideItem[];
}

const isActive = (item: SideItem, location: string) =>
  item.match ? item.match(location) : item.path === '/' ? location === '/' : location === item.path || location.startsWith(`${item.path}/`);

const EDGE_PX = 28;
const HOVER_EDGE_PX = 6;
const PIN_KEY = 'z3.sideNav.pinned';
const GROUPS_KEY = 'z3.sideNav.groups';
const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const SWIPE_PX = 56;

export function SideNavLayout({ groups, location, onNavigate, hrefFor, topbar, children, footer }: {
  groups: SideGroup[];
  location: string;
  onNavigate: (path: string) => void;
  /** Endereço real para itens externos (inclui o base path do app). */
  hrefFor?: (path: string) => string;
  /** Barra superior; recebe o botão ☰ (só aparece abaixo de lg). */
  topbar: (menuButton: ReactNode) => ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  // Computador: menu escondido; "peek" = aberto pelo mouse/setinha; "pinned" = fixo.
  const [pinned, setPinnedState] = useState<boolean>(() => readJson(PIN_KEY, false));
  const [peek, setPeek] = useState(false);
  const setPinned = (value: boolean) => {
    setPinnedState(value);
    setPeek(false);
    try { localStorage.setItem(PIN_KEY, JSON.stringify(value)); } catch { /* sem armazenamento: só nesta visita */ }
  };
  const railShown = pinned || peek;
  // Grupos que abrem e fecham. O grupo da tela atual começa aberto.
  const activeGroup = groups.find((g) => g.items.some((i) => !i.external && isActive(i, location)))?.id ?? null;
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => readJson(GROUPS_KEY, {}));
  const isOpenGroup = (id: string) => expanded[id] ?? id === activeGroup;
  const toggleGroup = (id: string) => setExpanded((prev) => {
    const next = { ...prev, [id]: !(prev[id] ?? id === activeGroup) };
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify(next)); } catch { /* ignora */ }
    return next;
  });
  useEffect(() => setPeek(false), [location]);
  // Mouse na borda esquerda abre o menu (só computador, quando não está fixo).
  useEffect(() => {
    if (pinned) return;
    const onMove = (e: MouseEvent) => {
      if (e.clientX <= HOVER_EDGE_PX && e.clientY > 72 && window.matchMedia('(min-width: 1024px)').matches) setPeek(true);
    };
    document.addEventListener('mousemove', onMove, { passive: true });
    return () => document.removeEventListener('mousemove', onMove);
  }, [pinned]);
  useEffect(() => {
    if (!peek) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPeek(false);
    // Clique fora do menu (aberto pela setinha) também fecha.
    const outside = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (t && !t.closest('#side-nav, [data-testid="side-nav-handle"]')) setPeek(false);
    };
    document.addEventListener('keydown', esc);
    document.addEventListener('mousedown', outside);
    return () => {
      document.removeEventListener('keydown', esc);
      document.removeEventListener('mousedown', outside);
    };
  }, [peek]);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => setOpen(false), [location]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', esc);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerRef.current?.querySelector<HTMLElement>('[aria-current="page"], button, a')?.focus();
    return () => {
      document.removeEventListener('keydown', esc);
      document.body.style.overflow = previous;
    };
  }, [open]);
  // Arrastar da borda esquerda abre; arrastar para a esquerda fecha (só abaixo de lg).
  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    const desktop = () => window.matchMedia('(min-width: 1024px)').matches;
    const onStart = (e: TouchEvent) => {
      if (desktop() || e.touches.length !== 1) return;
      const t = e.touches[0];
      start = open || t.clientX <= EDGE_PX ? { x: t.clientX, y: t.clientY } : null;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = Math.abs(t.clientY - start.y);
      if (!open && dx > SWIPE_PX && dy < 60) setOpen(true);
      if (open && dx < -SWIPE_PX && dy < 60) setOpen(false);
      start = null;
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchend', onEnd);
    };
  }, [open]);

  const menuButton = (
    <button type="button" className="grid h-10 w-10 place-items-center rounded-xl text-white/85 transition hover:bg-white/10 lg:hidden" aria-label="Abrir menu" aria-expanded={open} aria-controls="side-nav-drawer" onClick={() => setOpen(true)} data-testid="button-open-menu">
      <Menu size={21} />
    </button>
  );

  const list = (variant: 'rail' | 'drawer') => (
    <nav aria-label="Navegação principal" className="space-y-2" data-testid={`side-nav-${variant}`}>
      {groups.map((g) => {
        const groupOpen = isOpenGroup(g.id);
        return (
        <div key={g.id} data-testid={`side-group-${g.id}`} data-open={groupOpen}>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[11px] font-extrabold uppercase tracking-[0.16em] text-[var(--z3-text-2)] transition hover:bg-[var(--z3-surface-2)] hover:text-[var(--z3-text)]"
            aria-expanded={groupOpen}
            aria-controls={`side-group-items-${variant}-${g.id}`}
            onClick={() => toggleGroup(g.id)}
            data-testid={variant === 'drawer' ? `side-group-toggle-${g.id}-mobile` : `side-group-toggle-${g.id}`}
          >
            <span className="min-w-0 flex-1 truncate">{g.label}</span>
            {!groupOpen && g.id === activeGroup ? <span className="h-1.5 w-1.5 rounded-full bg-[var(--z3-purple)]" aria-label="tela atual neste grupo" /> : null}
            <ChevronDown size={14} className={`shrink-0 transition-transform ${groupOpen ? '' : '-rotate-90'}`} aria-hidden />
          </button>
          <ul id={`side-group-items-${variant}-${g.id}`} className={`mt-1 space-y-0.5 ${groupOpen ? '' : 'hidden'}`}>
            {g.items.map((item) => {
              const on = !item.external && isActive(item, location);
              const Icon = item.icon;
              const cls = `group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${on ? 'bg-[var(--z3-select-soft)] text-[var(--z3-select-ink)]' : 'text-[var(--z3-text-2)] hover:bg-[var(--z3-surface-2)] hover:text-[var(--z3-text)]'}`;
              const inner = (
                <>
                  {on ? <span className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-[var(--z3-purple)]" aria-hidden /> : null}
                  <Icon size={17} className={on ? 'text-[var(--z3-purple)]' : 'text-[var(--z3-text-3)] group-hover:text-[var(--z3-cyan-ink)]'} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.external ? <ExternalLink size={13} className="text-[var(--z3-text-3)]" aria-hidden /> : null}
                </>
              );
              return (
                <li key={item.testId}>
                  {item.external ? (
                    <a href={hrefFor ? hrefFor(item.path) : item.path} target="_blank" rel="noreferrer" className={cls} onClick={close} data-testid={variant === 'drawer' ? `${item.testId}-mobile` : item.testId}>{inner}</a>
                  ) : (
                    <button type="button" className={cls} aria-current={on ? 'page' : undefined} onClick={() => { onNavigate(item.path); close(); }} data-testid={variant === 'drawer' ? `${item.testId}-mobile` : item.testId}>{inner}</button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-[100dvh]">
      {topbar(menuButton)}
      {/* Computador: setinha na borda esquerda abre o menu escondido. */}
      {!railShown ? (
        <button type="button" className="fixed left-0 top-1/2 z-20 hidden h-14 w-5 -translate-y-1/2 place-items-center rounded-r-xl border border-l-0 border-[var(--z3-border)] bg-[var(--z3-surface)] text-[var(--z3-text-2)] shadow-[var(--z3-shadow-sm,0_1px_3px_rgba(0,0,0,0.12))] transition hover:w-7 hover:text-[var(--z3-purple)] lg:grid" aria-label="Abrir menu" aria-controls="side-nav" aria-expanded={false} onClick={() => setPeek(true)} onMouseEnter={() => setPeek(true)} data-testid="side-nav-handle">
          <ChevronRight size={16} />
        </button>
      ) : null}
      <aside
        id="side-nav"
        className={`fixed bottom-0 left-0 top-[72px] z-30 hidden w-[264px] overflow-y-auto border-r border-[var(--z3-border)] bg-[var(--z3-surface)] px-3 py-4 transition-transform duration-200 ease-out lg:block ${railShown ? 'translate-x-0' : '-translate-x-full'} ${peek && !pinned ? 'shadow-[var(--z3-shadow-lg)]' : ''}`}
        onMouseLeave={() => { if (!pinned) setPeek(false); }}
        aria-hidden={!railShown}
        inert={!railShown ? true : undefined}
        data-testid="side-nav"
        data-shown={railShown}
        data-pinned={pinned}
      >
        <div className="mb-2 flex items-center justify-end gap-1 px-1">
          <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-[var(--z3-text-3)] hover:bg-[var(--z3-surface-2)] hover:text-[var(--z3-text)]" onClick={() => setPinned(!pinned)} aria-pressed={pinned} aria-label={pinned ? 'Soltar menu (esconder)' : 'Fixar menu aberto'} title={pinned ? 'Soltar menu (esconder)' : 'Fixar menu aberto'} data-testid="side-nav-pin">{pinned ? <PinOff size={15} /> : <Pin size={15} />}</button>
          <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-[var(--z3-text-3)] hover:bg-[var(--z3-surface-2)] hover:text-[var(--z3-text)]" onClick={() => (pinned ? setPinned(false) : setPeek(false))} aria-label="Esconder menu" title="Esconder menu" data-testid="side-nav-hide"><ChevronLeft size={16} /></button>
        </div>
        {list('rail')}
        {footer ? <div className="mt-6 border-t border-[var(--z3-border)] px-3 pt-4">{footer}</div> : null}
      </aside>
      {/* Gaveta (celular/tablet): abre na frente do conteúdo. */}
      <div className={`fixed inset-0 z-40 bg-[#14161c]/50 backdrop-blur-[2px] transition-opacity lg:hidden ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={close} aria-hidden data-testid="side-nav-backdrop" />
      <aside
        id="side-nav-drawer"
        ref={drawerRef}
        className={`fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-[320px] flex-col bg-[var(--z3-surface)] shadow-[var(--z3-shadow-lg)] transition-transform duration-200 ease-out lg:hidden ${open ? 'translate-x-0' : '-translate-x-full'}`}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        aria-hidden={!open}
        inert={!open ? true : undefined}
        data-testid="side-nav-drawer"
        data-open={open}
      >
        <div className="flex h-[64px] shrink-0 items-center justify-between bg-[var(--z3-graphite)] px-4 text-white">
          <span className="text-sm font-extrabold tracking-wide">Menu <span className="text-[var(--z3-cyan)]">Zero3 PRO</span></span>
          <button type="button" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-white/10" onClick={close} aria-label="Fechar menu" data-testid="button-close-menu"><X size={19} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          {list('drawer')}
          {footer ? <div className="mt-6 border-t border-[var(--z3-border)] px-3 pt-4">{footer}</div> : null}
        </div>
      </aside>
      <div className={`transition-[padding] duration-200 ${pinned ? 'lg:pl-[264px]' : ''}`}>{children}</div>
    </div>
  );
}
