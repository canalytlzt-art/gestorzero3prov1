import { useMemo, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { can } from '@workspace/timer-engine';
import { TimerProvider, useTimerMe } from './context';
import { SideNavLayout } from '@/components/side-nav';
import { timerSideGroups } from './side-groups';
import { DemoStudentLoginForm, StudentLoginScreen } from './pages/student-login';
import type { TimerBackend } from './backend/types';
import { TvPage } from './pages/tv-page';
import { TvLab } from './tv-lab';
import { TimerRoutes } from './timer-module';
import { BrandLogo } from '@/components/brand-logo';
import { StudentApp } from './pages/student-app';
import { StudentScreenTv } from './pages/student-screen-tv';

/** Casca da prévia local (somente demonstração; nunca entra no build de produção). */

export function DemoTimerApp({ backend, roleSwitcher }: { backend: TimerBackend; roleSwitcher: ReactNode }) {
  const [location, navigate] = useLocation();
  const content = useMemo(() => <TimerRoutes hideNav />, []);
  if (location.startsWith('/demo/aluno/entrar')) {
    // Login do aluno (prévia): mesmo visual do app real, com formulário fictício.
    return <StudentLoginScreen form={<DemoStudentLoginForm onEnter={() => navigate('/demo/aluno')} />} footnote="Prévia local: no app real o login é pelo e-mail cadastrado pela equipe." />;
  }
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
      <DemoShell location={location} navigate={navigate} roleSwitcher={roleSwitcher}>{content}</DemoShell>
    </TimerProvider>
  );
}

/** Casca da prévia com o mesmo menu lateral do Gestor (permissões do perfil simulado). */
function DemoShell({ location, navigate, roleSwitcher, children }: { location: string; navigate: (path: string) => void; roleSwitcher: ReactNode; children: ReactNode }) {
  const me = useTimerMe();
  const groups = timerSideGroups({ base: '/demo/timer', tvPath: '/demo/tv', studentLoginPath: '/demo/aluno/entrar', allowed: (p) => !p || can(me.data?.role, p) });
  const appBase = import.meta.env.BASE_URL.replace(/\/$/, '');
  return (
    <div className="z3-textured text-[var(--z3-text)]">
      <SideNavLayout
        groups={groups}
        location={location}
        onNavigate={navigate}
        hrefFor={(path) => `${appBase}${path}`}
        footer={<div className="space-y-2 rounded-xl bg-amber-100 p-2.5 text-[11px] font-semibold text-amber-950" data-testid="demo-banner">Prévia local · dados fictícios, sem login e sem servidor. <div className="mt-1">{roleSwitcher}</div></div>}
        topbar={(menuButton) => (
          <header className="z3-brand-header sticky top-0 z-20 h-[72px] border-b border-[var(--z3-graphite-3)] bg-[var(--z3-graphite)] text-white">
            <div className="flex h-[72px] items-center justify-between gap-3 px-3 sm:px-6 lg:px-8">
              <div className="flex items-center gap-2 sm:gap-4">{menuButton}<BrandLogo tone="dark" height={24} /></div>
              <span className="rounded-full bg-amber-400 px-3 py-1 text-[11px] font-extrabold uppercase text-black">Demonstração</span>
            </div>
          </header>
        )}
      >
        <main className="mx-auto max-w-[1440px] px-4 pb-12 pt-6 sm:px-7 lg:px-10">
          <p className="z3-eyebrow">zero3 pro / {location.startsWith('/demo/timer/alunos') ? 'treino dos alunos' : 'treinos e aulas'}</p>
          <h1 className="mb-5 mt-1 font-[family-name:var(--z3-font-display)] text-[clamp(2rem,4vw,3rem)] font-extrabold tracking-[-0.06em]">{location.startsWith('/demo/timer/alunos') ? 'Treino dos alunos' : 'Timer'}<span className="text-[var(--z3-cyan)]">.</span></h1>
          {children}
        </main>
      </SideNavLayout>
    </div>
  );
}
