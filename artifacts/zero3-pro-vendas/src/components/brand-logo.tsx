/**
 * Logo oficial Zero3 PRO (arquivos de public/brand, gerados sem alteração de cor a partir da pasta
 * oficial do Drive com scripts/design/crop-logo.mjs e resize-icon.mjs). Nunca substituir por texto estilizado.
 * Paleta oficial vigente: azul #04BEDF + roxo #8455EA (a paleta antiga do brandbook não é usada).
 * - tone="light": fundo claro → versão azul-roxo.
 * - tone="dark":  fundo escuro → versão branco-azul.
 * - variant="line" (padrão): logo secundário em uma linha, para cabeçalhos.
 * - variant="primary": logo primário (ZERO3 com PRO abaixo), para telas de entrada, espera e encerramento.
 */
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
export const LOGO_RATIO = 4003 / 540;
export const PRIMARY_LOGO_RATIO = 3973 / 1343;

type Tone = 'light' | 'dark';
type Variant = 'line' | 'primary';

export const brandLogoSrc = (tone: Tone, variant: Variant = 'line') =>
  variant === 'primary'
    ? `${basePath}/brand/${tone === 'dark' ? 'zero3pro-logo-primario-branco-azul.png' : 'zero3pro-logo-primario-azul-roxo.png'}`
    : `${basePath}/brand/${tone === 'dark' ? 'zero3pro-logo-branco-azul.png' : 'zero3pro-logo-azul-roxo.png'}`;

/** Avatar oficial (círculo grafite com 03 azul e PRO roxo), usado como ícone do app e selo. */
export const brandAvatarSrc = `${basePath}/brand/zero3pro-avatar-azul-roxo-256.png`;

export function BrandLogo({ tone = 'light', variant = 'line', height = 28, className = '', style }: { tone?: Tone; variant?: Variant; height?: number | string; className?: string; style?: React.CSSProperties }) {
  const h = typeof height === 'number' ? `${height}px` : height;
  return (
    <img
      src={brandLogoSrc(tone, variant)}
      alt="Zero3 PRO"
      draggable={false}
      className={`block select-none ${className}`}
      style={{ height: h, width: 'auto', aspectRatio: `${variant === 'primary' ? PRIMARY_LOGO_RATIO : LOGO_RATIO}`, ...style }}
      data-testid="brand-logo"
      data-tone={tone}
      data-variant={variant}
    />
  );
}

export function BrandAvatar({ size = 40, className = '' }: { size?: number; className?: string }) {
  return <img src={brandAvatarSrc} alt="Zero3 PRO" width={size} height={size} draggable={false} className={`block select-none rounded-full ${className}`} data-testid="brand-avatar" />;
}
