/**
 * Logo oficial Zero3 PRO (arquivos de public/brand, recortados sem alteração dos originais
 * com scripts/design/crop-logo.mjs). Nunca substituir por texto estilizado.
 * - tone="light": fundo claro → versão azul-roxo.
 * - tone="dark":  fundo escuro → versão branco-azul.
 */
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
export const LOGO_RATIO = 4003 / 540;

export const brandLogoSrc = (tone: 'light' | 'dark') =>
  `${basePath}/brand/${tone === 'dark' ? 'zero3pro-logo-branco-azul.png' : 'zero3pro-logo-azul-roxo.png'}`;

export function BrandLogo({ tone = 'light', height = 28, className = '', style }: { tone?: 'light' | 'dark'; height?: number | string; className?: string; style?: React.CSSProperties }) {
  const h = typeof height === 'number' ? `${height}px` : height;
  return (
    <img
      src={brandLogoSrc(tone)}
      alt="Zero3 PRO"
      draggable={false}
      className={`block select-none ${className}`}
      style={{ height: h, width: 'auto', aspectRatio: `${LOGO_RATIO}`, ...style }}
      data-testid="brand-logo"
      data-tone={tone}
    />
  );
}
