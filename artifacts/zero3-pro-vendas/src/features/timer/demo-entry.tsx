import { useState } from 'react';
import type { Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Redirect, Route, Router as WouterRouter, Switch } from 'wouter';
import { ROLE_LABELS, type TimerRole } from '@workspace/timer-engine';
import { TooltipProvider } from '@/components/ui/tooltip';
import { createDemoTimerBackend, getDemoRole, resetDemoData, setDemoRole } from './backend/demo-backend';
import { DemoTimerApp } from './demo-app';

/**
 * Prévia local do Timer (somente quando VITE_ZERO3_DEMO=1; não entra no build de produção).
 * Sem Clerk, sem Worker e sem banco: dados fictícios no localStorage deste navegador.
 */
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const backend = createDemoTimerBackend();
const client = new QueryClient({ defaultOptions: { queries: { retry: 0 } } });

function RoleSwitcher() {
  const [role, setRole] = useState<TimerRole>(getDemoRole());
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <label className="inline-flex items-center gap-1">
        Perfil simulado:
        <select
          className="rounded-md border border-black/30 bg-white/80 px-1.5 py-0.5"
          value={role}
          onChange={(e) => {
            setDemoRole(e.target.value as TimerRole);
            setRole(e.target.value as TimerRole);
            void client.invalidateQueries();
          }}
          data-testid="demo-role"
        >
          {(['admin', 'head_coach', 'coach'] as const).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
      </label>
      <button className="underline" onClick={() => { resetDemoData(); window.location.reload(); }}>Restaurar dados fictícios</button>
    </span>
  );
}

export function renderDemo(root: Root) {
  root.render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <WouterRouter base={basePath}>
          <Switch>
            <Route path="/demo"><Redirect to="/demo/timer" /></Route>
            <Route path="/demo/*?"><DemoTimerApp backend={backend} roleSwitcher={<RoleSwitcher />} /></Route>
          </Switch>
        </WouterRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
