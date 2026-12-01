import { createContext, useContext, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { can, type TimerPermission } from '@workspace/timer-engine';
import type { TimerBackend, TimerMe } from './backend/types';

interface TimerContextValue {
  backend: TimerBackend;
  /** Prefixo das rotas do módulo (ex.: "/timer" ou "/demo/timer"). */
  base: string;
  /** Rota da TV (ex.: "/tv" ou "/demo/tv"). */
  tvPath: string;
}

const TimerContext = createContext<TimerContextValue | null>(null);

export function TimerProvider({ backend, base, tvPath, children }: TimerContextValue & { children: ReactNode }) {
  return <TimerContext.Provider value={{ backend, base, tvPath }}>{children}</TimerContext.Provider>;
}

export function useTimer(): TimerContextValue {
  const value = useContext(TimerContext);
  if (!value) throw new Error('TimerProvider ausente.');
  return value;
}

export const timerKeys = {
  me: (kind: string) => ['timer', kind, 'me'] as const,
  programs: (kind: string, from: string, to: string) => ['timer', kind, 'programs', from, to] as const,
  program: (kind: string, id: string) => ['timer', kind, 'program', id] as const,
  classes: (kind: string, from: string, to: string) => ['timer', kind, 'classes', from, to] as const,
  class: (kind: string, id: string) => ['timer', kind, 'class', id] as const,
  slots: (kind: string) => ['timer', kind, 'slots'] as const,
  members: (kind: string) => ['timer', kind, 'members'] as const,
  templates: (kind: string) => ['timer', kind, 'templates'] as const,
  settings: (kind: string) => ['timer', kind, 'settings'] as const,
  devices: (kind: string) => ['timer', kind, 'devices'] as const,
  all: (kind: string) => ['timer', kind] as const,
};

export function useTimerMe() {
  const { backend } = useTimer();
  return useQuery<TimerMe>({ queryKey: timerKeys.me(backend.kind), queryFn: () => backend.me(), staleTime: 60_000, retry: 1 });
}

/** Permissão no cliente serve só para esconder/ desabilitar; o backend sempre revalida. */
export function useCan(permission: TimerPermission): boolean {
  const me = useTimerMe();
  return can(me.data?.role, permission);
}
