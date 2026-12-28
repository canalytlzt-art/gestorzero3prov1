import { createRoot } from 'react-dom/client';

import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';

const root = createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
});

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const isDemoPath = window.location.pathname.startsWith(`${basePath}/demo`);
// Tela da TV: entrada própria e leve (sem Clerk/vendas), ver tv-entry.tsx.
const isTvPath = /^\/tv\/?$/.test(window.location.pathname.slice(basePath.length));
const loadApp = () => import('./App').then((m) => m.default);

// Prévia local do Timer: só existe quando o build/dev é iniciado com VITE_ZERO3_DEMO=1.
// Sem essa variável (produção), este ramo é eliminado do bundle.
if (import.meta.env.VITE_ZERO3_DEMO === '1' && isDemoPath) {
  void import('./features/timer/demo-entry').then(({ renderDemo }) => renderDemo(root));
} else if (import.meta.env.VITE_ZERO3_DEMO === '1') {
  // Prévia local: Gestor real com usuário fictício (Clerk substituído) e API local com dados fictícios.
  void loadApp().then((App) => root.render(
    <ErrorBoundary>
      <div
        role="note"
        style={{ position: 'fixed', bottom: 12, left: 12, zIndex: 9999, borderRadius: 8, background: '#f5b301', color: '#15171d', padding: '6px 10px', font: '700 11px/1.2 Montserrat, sans-serif', letterSpacing: '.06em', textTransform: 'uppercase', pointerEvents: 'none' }}
      >
        Prévia local · dados fictícios
      </div>
      <App />
    </ErrorBoundary>,
  ));
} else if (isTvPath) {
  void import('./tv-entry').then(({ renderTv }) => renderTv(root, basePath));
} else {
  void loadApp().then((App) => root.render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>,
  ));
}
