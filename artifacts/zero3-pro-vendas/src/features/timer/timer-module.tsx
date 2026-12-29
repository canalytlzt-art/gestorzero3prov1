import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Route, Switch, useLocation } from 'wouter';
import { can, type TimerPermission } from '@workspace/timer-engine';
import { TimerProvider, timerKeys, useTimer, useTimerMe } from './context';
import { createHttpTimerBackend } from './backend/http-backend';
import { createDemoTimerBackend } from './backend/demo-backend';
import { TimerApiError, type TimerBackend } from './backend/types';
import { OverviewPage } from './pages/overview';
import { CalendarPage } from './pages/calendar';
import { ProgramEditorPage } from './pages/program-editor';
import { ClassPage } from './pages/class-page';
import { CommandCenterPage } from './pages/command-center';
import { QuickTimerPage } from './pages/quick-timer';
import { TvPage } from './pages/tv-page';
import { TvErrorBoundary, tvFallback } from './live/tv-self-heal';
import { StudentScreenTv } from './pages/student-screen-tv';
import { BrandLogo as TvLogo } from '@/components/brand-logo';
import { AdminPage, AudioSettingsPage, DevicesPage } from './pages/manage';
import { LibraryPage, TemplateEditorPage } from './pages/library';
import { ProfessorsPage } from './pages/professors';
import { NoticesPage } from './pages/notices';
import { CONFIG_AREAS, ConfigHubPage, SupportPage } from './pages/support';
import { EmptyState, ErrorNote } from './components/ui';
import { StudentsPage } from './pages/students';
import { StudentApp } from './pages/student-app';
import { StudentPreviewPage } from './pages/student-preview';
import { useClerk } from '@clerk/react';

const NAV: Array<{ path: string; label: string; permission?: TimerPermission; testId: string; also?: string[] }> = [
  { path: '', label: 'Visão geral', testId: 'timer-nav-overview' },
  { path: '/calendario', label: 'Calendário', testId: 'timer-nav-calendar' },
  { path: '/treinos', label: 'Gestão de treinos', permission: 'program.edit', testId: 'timer-nav-trainings', also: ['/semana', '/programa'] },
  { path: '/professores', label: 'Gestão de professores', permission: 'class.assign', testId: 'timer-nav-professors' },
  { path: '/alunos', label: 'Alunos', permission: 'students.manage', testId: 'timer-nav-students' },
  { path: '/comando', label: 'Coach', permission: 'session.control', testId: 'timer-nav-command' },
  { path: '/rapido', label: 'Cronômetro rápido', permission: 'session.control', testId: 'timer-nav-quick' },
  { path: '/suporte', label: 'Suporte', testId: 'timer-nav-support' },
  { path: '/config', label: 'Configurações', testId: 'timer-nav-config', also: ['/admin', '/salas', '/audio', '/biblioteca', '/avisos'] },
];

/** Mesma regra do menu aplicada à URL: abrir o endereço direto não mostra a tela. */
const ROUTE_PERMS: Array<[string, TimerPermission]> = [
  ['/treinos', 'program.edit'],
  ['/semana', 'program.edit'],
  ['/programa', 'program.edit'],
  ['/professores', 'class.assign'],
  ['/alunos', 'students.manage'],
  ['/comando', 'session.control'],
  ['/rapido', 'session.control'],
  ['/admin', 'members.manage'],
  ['/avisos', 'settings.manage'],
  ['/audio', 'session.control'],
  ['/biblioteca', 'library.use'],
];

const CONFIG_PERMS: Record<string, TimerPermission | undefined> = {
  '/admin': 'members.manage',
  '/salas': undefined,
  '/audio': 'session.control',
  '/biblioteca': 'library.use',
  '/avisos': 'settings.manage',
};

/** `hideNav`: dentro do Gestor o menu do Timer fica no menu lateral (29/12/2026); a prévia local também usa o lateral. */
export function TimerRoutes({ hideNav = false }: { hideNav?: boolean } = {}) {
  const { base, tvPath } = useTimer();
  const me = useTimerMe();
  const [location] = useLocation();
  if (me.isLoading) return <div className="skeleton h-48 rounded-3xl" />;
  if (me.error) return <ErrorNote error={me.error} />;
  const items = NAV.filter((n) => !n.permission || can(me.data?.role, n.permission));
  const isAt = (path: string) => location === `${base}${path}` || location.startsWith(`${base}${path}/`);
  const configAreas = CONFIG_AREAS.filter((a) => !CONFIG_PERMS[a.path] || can(me.data?.role, CONFIG_PERMS[a.path]!));
  const inConfig = ['/config', ...configAreas.map((a) => a.path)].some(isAt);
  const blocked = ROUTE_PERMS.find(([path, permission]) => isAt(path) && !can(me.data?.role, permission));
  return (
    <div className="z3-timer" data-testid="timer-module">
      {hideNav ? null : <nav className="z3-scroll-row -mx-1 mb-3 flex gap-1 overflow-x-auto px-1 pb-1" aria-label="Seções do Timer">
        {items.map((item) => {
          const href = `${base}${item.path}`;
          const active = item.path === '' ? location === base || location === `${base}/` : [item.path, ...(item.also ?? [])].some(isAt);
          return (
            <Link key={item.path} href={href} className="z3-tab shrink-0" aria-current={active ? 'page' : undefined} data-testid={item.testId}>
              {item.label}
            </Link>
          );
        })}
        <a href={tvPath} target="_blank" rel="noreferrer" className="z3-btn z3-btn-dark !min-h-9 shrink-0 !text-[13px]" data-testid="timer-nav-tv">TV ↗</a>
      </nav>}
      {inConfig ? (
        <nav className="z3-scroll-row -mx-1 mb-5 flex gap-1 overflow-x-auto rounded-2xl border border-[var(--z3-border)] bg-[var(--z3-surface)] p-1" aria-label="Configurações do Timer" data-testid="timer-config-nav">
          {configAreas.map((a) => (
            <Link key={a.path} href={`${base}${a.path}`} className="z3-tab shrink-0" aria-current={isAt(a.path) ? 'page' : undefined} data-testid={`timer-config-${a.path.slice(1)}`}>
              {a.label}
            </Link>
          ))}
        </nav>
      ) : <div className="mb-2" />}
      {blocked ? (
        <div data-testid="timer-route-denied"><EmptyState title="Acesso restrito ao seu cargo">Esta área não faz parte das permissões do seu perfil. Fale com o administrador se precisar dela.</EmptyState></div>
      ) : (
      <Switch>
        <Route path={base}><OverviewPage /></Route>
        <Route path={`${base}/calendario`}><CalendarPage /></Route>
        <Route path={`${base}/treinos`}><CalendarPage initialView="week" /></Route>
        <Route path={`${base}/semana`}><CalendarPage initialView="week" /></Route>
        <Route path={`${base}/programa/:id`}>{(params) => <ProgramEditorPage key={params.id} id={params.id} />}</Route>
        <Route path={`${base}/aula/:id`}>{(params) => <ClassPage key={params.id} id={params.id} />}</Route>
        <Route path={`${base}/professores`}><ProfessorsPage /></Route>
        <Route path={`${base}/alunos/previa`}><StudentPreviewPage /></Route>
        <Route path={`${base}/alunos`}><StudentsPage /></Route>
        <Route path={`${base}/comando`}><CommandCenterPage /></Route>
        <Route path={`${base}/rapido`}><QuickTimerPage /></Route>
        <Route path={`${base}/suporte`}><SupportPage /></Route>
        <Route path={`${base}/config`}><ConfigHubPage /></Route>
        <Route path={`${base}/biblioteca/:id`}>{(params) => <TemplateEditorPage key={params.id} id={params.id} />}</Route>
        <Route path={`${base}/biblioteca`}><LibraryPage /></Route>
        <Route path={`${base}/avisos`}><NoticesPage /></Route>
        <Route path={`${base}/audio`}><AudioSettingsPage /></Route>
        <Route path={`${base}/salas`}><DevicesPage /></Route>
        <Route path={`${base}/admin`}><AdminPage /></Route>
        <Route><EmptyState title="Página do Timer não encontrada" /></Route>
      </Switch>
      )}
    </div>
  );
}

let httpBackend: TimerBackend | null = null;
// Na prévia local (VITE_ZERO3_DEMO=1) o Timer usa o backend de demonstração do navegador.
const getHttpBackend = () =>
  (httpBackend ??= import.meta.env.VITE_ZERO3_DEMO === '1' ? createDemoTimerBackend() : createHttpTimerBackend());

/** Módulo do Timer dentro do Gestor (Workspace). */
export default function TimerModule({ sideNav = false }: { sideNav?: boolean }) {
  return (
    <TimerProvider backend={getHttpBackend()} base="/timer" tvPath="/tv">
      <TimerRoutes hideNav={sideNav} />
    </TimerProvider>
  );
}

/**
 * Visualizar como aluno (dentro do celular da página Treino dos alunos): app do aluno escolhido, somente leitura.
 * O servidor confere students.manage e recusa gravações (cabeçalho x-zero3-student-preview).
 */
export function StudentPreviewApp() {
  const id = new URLSearchParams(window.location.search).get('aluno') ?? '';
  const backend = useMemo(() => createHttpTimerBackend({ previewStudentId: id }), [id]);
  return (
    <div className="relative">
      <StudentApp backend={backend} />
      <div className="pointer-events-none fixed right-2 top-2 z-40 rounded-full bg-[#8455ea] px-3 py-1 text-[11px] font-extrabold uppercase text-white" data-testid="student-preview-badge">Prévia · somente leitura</div>
    </div>
  );
}

/** Modo TV real (fora do Workspace; sem menus do Gestor; acesso pelo link da sala ou login). */
/** TV do aluno: link temporário de 3 h gerado no app do aluno (sem login). */
export function StudentScreenTvRoute() {
  return (
    <TvErrorBoundary fallback={tvFallback(<TvLogo tone="dark" variant="primary" height="12vh" />)}><StudentScreenTv backend={getHttpBackend()} /></TvErrorBoundary>
  );
}

export function TimerTvRoute() {
  return (
    <TimerProvider backend={getHttpBackend()} base="/timer" tvPath="/tv">
      <TvErrorBoundary fallback={tvFallback(<TvLogo tone="dark" variant="primary" height="12vh" />)}><TvPage /></TvErrorBoundary>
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
  const code = me.error instanceof TimerApiError ? me.error.code : undefined;
  // Conta de aluno: só o app do aluno (perfil, treino do dia e calendário).
  if (code === 'timer_student') return <StudentAppWithSignOut backend={backend} />;
  if (code === 'student_inactive') {
    return <div className="grid min-h-[100dvh] place-items-center p-6" data-testid="student-inactive"><div className="max-w-md rounded-3xl border border-[var(--z3-border)] bg-white p-6 text-center shadow-sm"><p className="text-lg font-extrabold">Acesso de aluno desativado</p><p className="mt-2 text-sm text-[var(--z3-text-2)]">{me.error!.message}</p></div></div>;
  }
  if (code === 'timer_access_pending' || code === 'timer_access_blocked' || code === 'timer_access_deleted') {
    return (
      <div className="grid min-h-[100dvh] place-items-center p-6" data-testid={`timer-access-${code.replace('timer_access_', '')}`}>
        <div className="max-w-md rounded-3xl border border-[var(--z3-border)] bg-white p-6 text-center shadow-sm">
          <p className="text-lg font-extrabold">{code === 'timer_access_pending' ? 'Cadastro recebido' : code === 'timer_access_blocked' ? 'Acesso bloqueado' : 'Acesso encerrado'}</p>
          <p className="mt-2 text-sm text-[var(--z3-text-2)]">{me.error!.message}</p>
        </div>
      </div>
    );
  }
  if (me.error || !me.data) return <>{fallback}</>;
  return <>{children}</>;
}

function StudentAppWithSignOut({ backend }: { backend: TimerBackend }) {
  const { signOut } = useClerk();
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
  return <StudentApp backend={backend} onSignOut={() => void signOut({ redirectUrl: basePath || '/' })} />;
}
