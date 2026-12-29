import { useMemo, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { TimerProvider } from './context';
import type { TimerBackend } from './backend/types';
import { TvPage } from './pages/tv-page';
import { TvLab } from './tv-lab';
import { TimerRoutes } from './timer-module';
import { BrandLogo } from '@/components/brand-logo';
import { StudentApp } from './pages/student-app';
import { StudentScreenTv } from './pages/student-screen-tv';

/** Casca da prévia local (somente demonstração; nunca entra no build de produção). */

export function DemoTimerApp({ backend, roleSwitcher }: { backend: TimerBackend; roleSwitcher: ReactNode }) {
  const [location] = useLocation();
  const content = useMemo(() => <TimerRoutes />, []);
  if (location.startsWith('/demo/aluno')) {
    // App do aluno (prévia): a "aluna logada" é a primeira aluna fictícia.
    return <div className="relative"><StudentApp backend={backend} /><div className="pointer-events-none fixed right-2 top-2 z-40 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-extrabold uppercase text-black">Demonstração · dados fictícios</div></div>;
  }
  if (location.startsWith('/demo/tv/aluno')) {
    // TV do aluno (prévia): abre pelo link gerado em Timer → Esperar a TV no app do aluno.
    return <div className="relative"><StudentScreenTv backend={backend} /><div className="pointer-events-none fixed left-2 top-2 z-50 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-extrabold uppercase text-black" data-testid="demo-badge">Demonstração · dados fictícios</div></div>;
  }
  if (location.startsWith('/demo/tv-lab')) {
    // Laboratório de layout da TV (estados fixos, dados fictícios).
    return <TimerProvider backend={backend} base="/demo/timer" tvPath="/demo/tv"><TvLab /></TimerProvider>;
  }
  if (location.startsWith('/demo/tv')) {
    return (
      <TimerProvider backend={backend} base="/demo/timer" tvPath="/demo/tv">
        <div className="relative">
          <TvPage />
          <div className="pointer-events-none fixed left-2 top-2 z-50 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-extrabold uppercase text-black" data-testid="demo-badge">Demonstração · dados fictícios</div>
        </div>
      </TimerProvider>
    );
  }
  return (
    <TimerProvider backend={backend} base="/demo/timer" tvPath="/demo/tv">
      <div className="z3-textured text-[var(--z3-text)]">
        <div className="sticky top-0 z-30 flex flex-wrap items-center justify-center gap-3 bg-amber-400 px-4 py-2 text-center text-xs font-bold text-black" role="note" data-testid="demo-banner">
          MODO DEMONSTRAÇÃO LOCAL · dados fictícios, sem login e sem servidor (sincroniza abas deste navegador) {roleSwitcher}
        </div>
        <header className="z3-brand-header border-b border-[var(--z3-graphite-3)] bg-[var(--z3-graphite)] text-white">
          <div className="mx-auto flex h-[68px] max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-7 lg:px-10">
            <div className="flex items-center gap-6">
              <BrandLogo tone="dark" height={24} />
              <nav className="hidden items-center gap-1 lg:flex" aria-label="Navegação principal (demonstração)">
                {['Lançamentos', 'Check-in', 'Scoreboard', 'Gráficos'].map((label) => <span key={label} className="rounded-full px-4 py-2 text-[13px] font-semibold text-white/45" title="Módulo exige login (não disponível na demonstração)">{label}</span>)}
                <span className="z3-nav-dark rounded-full px-4 py-2 text-[13px] font-semibold" aria-current="page">Timer</span>
              </nav>
            </div>
            <span className="z3-chip !border-white/20 !bg-white/10 !text-white">Prévia local</span>
          </div>
        </header>
        <main className="mx-auto max-w-[1440px] px-4 pb-12 pt-6 sm:px-7 lg:px-10">
          <p className="z3-eyebrow">zero3 pro / treinos e aulas</p>
          <h1 className="mb-5 mt-1 font-[family-name:var(--z3-font-display)] text-[clamp(2rem,4vw,3rem)] font-extrabold tracking-[-0.06em]">Timer<span className="text-[var(--z3-cyan)]">.</span></h1>
          {content}
        </main>
      </div>
    </TimerProvider>
  );
}
