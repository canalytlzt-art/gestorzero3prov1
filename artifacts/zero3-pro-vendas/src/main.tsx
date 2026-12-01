import { createRoot } from 'react-dom/client';

import App from './App';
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

// Prévia local do Timer: só existe quando o build/dev é iniciado com VITE_ZERO3_DEMO=1.
// Sem essa variável (produção), este ramo é eliminado do bundle.
if (import.meta.env.VITE_ZERO3_DEMO === '1' && isDemoPath) {
  void import('./features/timer/demo-entry').then(({ renderDemo }) => renderDemo(root));
} else {
  root.render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>,
  );
}
