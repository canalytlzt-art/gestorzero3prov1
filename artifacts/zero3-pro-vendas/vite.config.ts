import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';
import { tvLegacyCss } from './build/tv-legacy-plugin';

export default defineConfig(async ({ command }) => {
const isBuild = command === 'build';

// PORT só importa para o servidor de desenvolvimento/preview (Replit, prévia local).
// No build ele não é usado, então não pode interromper a compilação.
const rawPort = process.env.PORT ?? (isBuild ? '5173' : undefined);

if (!rawPort) {
  throw new Error(
    'PORT environment variable is required but was not provided.',
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// O Worker serve o SPA na raiz do domínio; BASE_PATH só muda em hospedagens com subcaminho (Replit).
const basePath = process.env.BASE_PATH || '/';

if (!basePath.startsWith('/')) {
  throw new Error(`BASE_PATH must start with "/": "${basePath}"`);
}

// Prévia local (node scripts/dev/timer-demo.mjs): API com a lógica real do Worker sobre SQLite em
// memória + usuário fictício no lugar do Clerk. Só existe no servidor de desenvolvimento.
// Um build com VITE_ZERO3_DEMO=1 embutiria o backend fictício no app publicado: é recusado.
if (isBuild && process.env.VITE_ZERO3_DEMO) {
  throw new Error('VITE_ZERO3_DEMO não pode estar definido no build publicado (autenticação/dados fictícios).');
}
const demoPreview = !isBuild && process.env.VITE_ZERO3_DEMO === '1' && process.env.NODE_ENV !== 'production';

return {
  base: basePath,
  plugins: [
    react(),
    tailwindcss({ optimize: false }),
    // CSS alternativo para navegadores de TV antigos (sem @layer): só é baixado por eles.
    tvLegacyCss(),
    // Overlay de erros do Replit: só no servidor de desenvolvimento.
    ...(isBuild ? [] : [runtimeErrorOverlay()]),
    ...(demoPreview ? [await import('./dev/demo-api-plugin').then((m) => m.zero3DemoApi())] : []),
    ...(!isBuild &&
    process.env.NODE_ENV !== 'production' &&
    process.env.REPL_ID !== undefined
      ? [
          await import('@replit/vite-plugin-cartographer').then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, '..'),
            }),
          ),
          await import('@replit/vite-plugin-dev-banner').then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: [
      ...(demoPreview
        ? [
            { find: /^@clerk\/react$/, replacement: path.resolve(import.meta.dirname, 'dev/clerk-shim.tsx') },
            { find: /^@clerk\/react\/internal$/, replacement: path.resolve(import.meta.dirname, 'dev/clerk-internal-shim.ts') },
          ]
        : []),
      { find: '@', replacement: path.resolve(import.meta.dirname, 'src') },
      {
        find: '@assets',
        replacement: path.resolve(import.meta.dirname, '..', '..', 'attached_assets'),
      },
    ],
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  ...(demoPreview ? { optimizeDeps: { exclude: ['@clerk/react'] } } : {}),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
    // TVs (Tizen 5+/webOS 5+, Chromium 64+) e celulares antigos: sintaxe JS rebaixada pelo esbuild.
    // APIs novas recebem polyfill no index.html. O CSS principal continua moderno (ver tvLegacyCss).
    target: ['chrome64', 'safari12', 'firefox68', 'edge79'],
    cssTarget: ['chrome111', 'safari16.4', 'firefox128'],
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
};
});
