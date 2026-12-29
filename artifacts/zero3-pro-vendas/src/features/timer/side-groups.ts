import {
  CalendarDays, ClipboardList, Dumbbell, Eye, LayoutDashboard, LifeBuoy, LogIn, Settings, Smartphone, Timer, Tv, UserCog,
} from 'lucide-react';
import type { SideGroup, SideItem } from '@/components/side-nav';

type Perm = 'program.edit' | 'class.assign' | 'students.manage' | 'session.control';

/**
 * Grupos do menu lateral do Timer e do Treino dos alunos (29/12/2026). Mesmas permissões do menu antigo
 * (o backend continua conferindo cada rota). `base` = "/timer" no Gestor ou "/demo/timer" na prévia.
 */
export function timerSideGroups({ base, tvPath, studentLoginPath, allowed }: { base: string; tvPath: string; studentLoginPath: string; allowed: (permission?: Perm) => boolean }): SideGroup[] {
  const at = (l: string, paths: string[]) => paths.some((p) => l === `${base}${p}` || l.startsWith(`${base}${p}/`));
  const timer: Array<SideItem & { permission?: Perm }> = [
    { label: 'Visão geral', path: base, testId: 'nav-timer-overview', icon: LayoutDashboard, match: (l) => l === base || l === `${base}/` },
    { label: 'Calendário', path: `${base}/calendario`, testId: 'nav-timer-calendar', icon: CalendarDays },
    { label: 'Gestão de treinos', path: `${base}/treinos`, testId: 'nav-timer-trainings', icon: Dumbbell, permission: 'program.edit', match: (l) => at(l, ['/treinos', '/semana', '/programa']) },
    { label: 'Gestão de professores', path: `${base}/professores`, testId: 'nav-timer-professors', icon: UserCog, permission: 'class.assign' },
    { label: 'Coach (celular)', path: `${base}/comando`, testId: 'nav-timer-coach', icon: Smartphone, permission: 'session.control' },
    { label: 'Cronômetro rápido', path: `${base}/rapido`, testId: 'nav-timer-quick', icon: Timer, permission: 'session.control' },
    { label: 'TV', path: tvPath, testId: 'nav-timer-tv', icon: Tv, external: true },
    { label: 'Suporte', path: `${base}/suporte`, testId: 'nav-timer-support', icon: LifeBuoy },
    { label: 'Configurações', path: `${base}/config`, testId: 'nav-timer-settings', icon: Settings, match: (l) => at(l, ['/config', '/admin', '/salas', '/audio', '/biblioteca', '/avisos']) },
  ];
  const students: Array<SideItem & { permission?: Perm }> = [
    { label: 'Área do profissional', path: `${base}/alunos`, testId: 'nav-students-pro', icon: ClipboardList, permission: 'students.manage', match: (l) => (l === `${base}/alunos` || l.startsWith(`${base}/alunos/`)) && !l.startsWith(`${base}/alunos/previa`) },
    { label: 'Visualizar como aluno', path: `${base}/alunos/previa`, testId: 'nav-students-preview', icon: Eye, permission: 'students.manage' },
    { label: 'Login do aluno', path: studentLoginPath, testId: 'nav-students-login', icon: LogIn, permission: 'students.manage', external: true },
  ];
  const pick = (items: Array<SideItem & { permission?: Perm }>) => items.filter((i) => allowed(i.permission)).map(({ permission: _p, ...i }) => i);
  return [
    { id: 'timer', label: 'Timer', items: pick(timer) },
    { id: 'alunos', label: 'Treino dos alunos', items: pick(students) },
  ].filter((g) => g.items.length > 0);
}
