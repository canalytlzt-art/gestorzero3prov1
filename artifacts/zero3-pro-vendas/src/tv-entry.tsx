import type { Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Router as WouterRouter } from 'wouter';
import { BrandLogo } from '@/components/brand-logo';
import { TimerProvider } from '@/features/timer/context';
import { createHttpTimerBackend } from '@/features/timer/backend/http-backend';
import { TvErrorBoundary, tvFallback } from '@/features/timer/live/tv-self-heal';
import { TvPage } from '@/features/timer/pages/tv-page';

/**
 * Entrada leve da Tela da TV (`/tv`): sem Clerk, vendas, Scoreboard nem planilhas.
 * A TV não usa login (link fixo da sala ou dispositivo pareado), então baixa e interpreta muito menos
 * código — importante para navegadores de TV antigos ficarem 24 h no ar sem travar.
 */
export function renderTv(root: Root, basePath: string): void {
  const client = new QueryClient();
  root.render(
    <QueryClientProvider client={client}>
      <WouterRouter base={basePath}>
        <TimerProvider backend={createHttpTimerBackend()} base="/timer" tvPath="/tv">
          <TvErrorBoundary fallback={tvFallback(<BrandLogo tone="dark" variant="primary" height="12vh" />)}>
            <TvPage />
          </TvErrorBoundary>
        </TimerProvider>
      </WouterRouter>
    </QueryClientProvider>,
  );
}
