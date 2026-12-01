import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Route, Switch, useLocation } from 'wouter';
import { can, type TimerPermission } from '@workspace/timer-engine';
import { TimerProvider, timerKeys, useTimer, useTimerMe } from './context';
import { createHttpTimerBackend } from './backend/http-backend';
import { createDemoTimerBackend } from './backend/demo-backend';
import type { TimerBackend } from './backend/types';
import { OverviewPage } from './pages/overview';
import { CalendarPage } from './pages/calendar';
import { ProgramEditorPage } from './pages/program-editor';
import { ClassPage } from './pages/class-page';
import { CommandCenterPage } from './pages/command-center';
import { QuickTimerPage } from './pages/quick-timer';
import { TvPage } from './pages/tv-page';
import { AdminPage, AudioSettingsPage, DevicesPage, LibraryPage } from './pages/manage';
import { EmptyState, ErrorNote } from './components/ui';

const NAV: Array<{ path: string; label: string; permission?: TimerPermission; testId: string }> = [
  { path: '', label: 'Visão geral', testId: 'timer-nav-overview' },
  { path: '/calendario', label: 'Calendário', testId: 'timer-nav-calendar' },
  { path: '/semana', label: 'Programação semanal', testId: 'timer-nav-week' },
  { path: '/comando', label: 'Central de Comando', permission: 'session.control', testId: 'timer-nav-command' },
  { path: '/rapido', label: 'Cronômetro rápido', permission: 'session.control', testId: 'timer-nav-quick' },
  { path: '/biblioteca', label: 'Biblioteca', permission: 'library.use', testId: 'timer-nav-library' },
  { path: '/audio', label: 'Áudio', permission: 'session.control', testId: 'timer-nav-audio' },
  { path: '/salas', label: 'Salas e dispositivos', testId: 'timer-nav-rooms' },
  { path: '/admin', label: 'Administração', permission: 'settings.manage', testId: 'timer-nav-admin' },
];

export function TimerRoutes() {
  const { base, tvPath } = useTimer();
  const me = useTimerMe();
  const [location] = useLocation();
  if (me.isLoading) return <div className="skeleton h-48 rounded-3xl" />;
  if (me.error) return <ErrorNote error={me.error} />;
  const items = NAV.filter((n) => !n.permission || can(me.data?.role, n.permission));
  return (
    <div className="z3-timer" data-testid="timer-module">
      <nav className="-mx-1 mb-5 flex gap-1 overflow-x-auto px-1 pb-1" aria-label="Seções do Timer">
        {items.map((item) => {
          const href = `${base}${item.path}`;
          const active = item.path === '' ? location === base || location === `${base}/` : location.startsWith(href);
          return (
            <Link key={item.path} href={href} className="z3-tab shrink-0" aria-current={active ? 'page' : undefined} data-testid={item.testId}>
              {item.label}
            </Link>
          );
        })}
        <a href={tvPath} target="_blank" rel="noreferrer" className="z3-btn z3-btn-dark !min-h-9 shrink-0 !text-[13px]" data-testid="timer-nav-tv">Modo TV ↗</a>
      </nav>
      <Switch>
        <Route path={base}><OverviewPage /></Route>
        <Route path={`${base}/calendario`}><CalendarPage /></Route>
        <Route path={`${base}/semana`}><CalendarPage initialView="week" /></Route>
        <Route path={`${base}/programa/:id`}>{(params) => <ProgramEditorPage key={params.id} id={params.id} />}</Route>
        <Route path={`${base}/aula/:id`}>{(params) => <ClassPage key={params.id} id={params.id} />}</Route>
        <Route path={`${base}/comando`}><CommandCenterPage /></Route>
        <Route path={`${base}/rapido`}><QuickTimerPage /></Route>
        <Route path={`${base}/biblioteca`}><LibraryPage /></Route>
        <Route path={`${base}/audio`}><AudioSettingsPage /></Route>
        <Route path={`${base}/salas`}><DevicesPage /></Route>
        <Route path={`${base}/admin`}><AdminPage /></Route>
        <Route><EmptyState title="Página do Timer não encontrada" /></Route>
      </Switch>
    </div>
  );
}

let httpBackend: TimerBackend | null = null;
// Na prévia local (VITE_ZERO3_DEMO=1) o Timer usa o backend de demonstração do navegador.
const getHttpBackend = () =>
  (httpBackend ??= import.meta.env.VITE_ZERO3_DEMO === '1' ? createDemoTimerBackend() : createHttpTimerBackend());

/** Módulo do Timer dentro do Gestor (Workspace). */
export default function TimerModule() {
  return (
    <TimerProvider backend={getHttpBackend()} base="/timer" tvPath="/tv">
      <TimerRoutes />
    </TimerProvider>
  );
}

/** Modo TV real (fora do Workspace; sem menus do Gestor; acesso por pareamento ou login). */
export function TimerTvRoute() {
  return (
    <TimerProvider backend={getHttpBackend()} base="/timer" tvPath="/tv">
      <TvPage />
    </TimerProvider>
  );
}

/**
 * Usuário autenticado fora da allowlist administrativa: verifica perfil do Timer.
 * Coaches veem SOMENTE o Timer (o backend continua bloqueando vendas/financeiro/ocupação).
 */
export function TimerOnlyGate({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const backend = getHttpBackend();
  const me = useQuery({ queryKey: timerKeys.me('http'), queryFn: () => backend.me(), retry: false });
  if (me.isLoading) return <div className="grid min-h-[100dvh] place-items-center text-sm text-[var(--z3-text-3)]">Verificando acesso ao Timer…</div>;
  if (me.error || !me.data) return <>{fallback}</>;
  return <>{children}</>;
}
