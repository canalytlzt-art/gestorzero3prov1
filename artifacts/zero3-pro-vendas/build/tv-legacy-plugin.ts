import type { Plugin } from 'vite';
import { legacyCss } from '../src/lib/tv-legacy-css';

/**
 * Build: gera `<arquivo>.legacy.css` para cada CSS do app (navegadores de TV antigos) e marca o
 * <link> do index.html com `data-z3-legacy`. O script de compatibilidade do index.html troca o
 * href só quando o navegador não conhece `@layer`; navegadores atuais nunca baixam o legado.
 */
export const LEGACY_TARGETS = { chrome: 64 << 16, safari: 12 << 16, firefox: 68 << 16 };

export function tvLegacyCss(): Plugin {
  return {
    name: 'z3-tv-legacy-css',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_options, bundle) {
      const { transform } = await import('lightningcss');
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (asset.type !== 'asset' || !fileName.endsWith('.css') || fileName.endsWith('.legacy.css')) continue;
        const source = typeof asset.source === 'string' ? asset.source : Buffer.from(asset.source).toString('utf8');
        const lowered = transform({ filename: fileName, code: Buffer.from(source), targets: LEGACY_TARGETS, minify: true, errorRecovery: true }).code.toString();
        this.emitFile({ type: 'asset', fileName: fileName.replace(/\.css$/, '.legacy.css'), source: legacyCss(lowered) });
      }
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(/<link rel="stylesheet"([^>]*?)href="([^"]+?)\.css"([^>]*)>/g, (_m, a: string, href: string, b: string) =>
          `<link rel="stylesheet"${a}href="${href}.css" data-z3-legacy="${href}.legacy.css"${b}>`);
      },
    },
  };
}
