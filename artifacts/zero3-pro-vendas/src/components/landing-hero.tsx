import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowRight, LockKeyhole } from 'lucide-react';
import { Link } from 'wouter';
import { BrandLogo } from '@/components/brand-logo';
import '@/styles/abertura.css';

/**
 * Landing pública do Gestor Zero3 PRO. Sem dados do Gestor: só marca, texto e o acesso
 * (convite → login Clerk). A arte e a animação são decorativas; se falharem, o texto e o
 * botão continuam funcionando.
 */
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const ART_SRC = `${basePath}/brand/zero3-pro-abertura.webp`;
// Coordenadas na arte original (1672 × 941), da base até a ponta da chama.
const FLAME = 'M 518 963 C 561 862 578 829 638 784 S 745 730 782 671 S 794 558 805 504 S 843 412 890 380 S 973 363 1017 317 S 1045 253 1096 206 S 1212 157 1250 113 S 1262 36 1340 -20';
const WISPS = [
  'M 590 836 C 614 782 662 774 684 724 C 687 768 638 800 590 836 Z',
  'M 730 735 C 812 661 751 630 806 555 C 787 629 848 656 730 735 Z',
  'M 796 556 C 782 450 876 428 860 375 C 919 423 828 463 796 556 Z',
  'M 920 376 C 1008 338 979 289 1042 248 C 1021 299 1070 311 920 376 Z',
  'M 1035 289 C 1030 200 1156 185 1168 118 C 1197 172 1074 212 1035 289 Z',
  'M 1207 152 C 1294 99 1231 56 1327 9 C 1290 61 1332 98 1207 152 Z',
];
const EMBERS = [
  [594, 829, 3, 180], [699, 747, 4, 410], [754, 680, 2, 550],
  [810, 595, 3, 770], [789, 514, 4, 920], [849, 426, 2, 1050],
  [960, 368, 3, 1250], [1028, 300, 3, 1440], [1100, 207, 4, 1610],
  [1198, 158, 3, 1850], [1245, 100, 2, 2000], [1310, 53, 4, 2180],
];

export function NeonArtwork({ priority = false }: { priority?: boolean }) {
  const id = useId();
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  return (
    <div className="z3-neon-art pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className="z3-neon-frame absolute bottom-0">
        {status !== 'failed' && (
          <img
            src={ART_SRC}
            alt=""
            decoding="async"
            fetchPriority={priority ? 'high' : 'auto'}
            onLoad={() => setStatus('ready')}
            onError={() => setStatus('failed')}
            className="absolute inset-0 size-full select-none"
            data-testid="landing-art"
          />
        )}
        {status !== 'loading' && <svg className="absolute inset-0 size-full" viewBox="0 0 1672 941" focusable="false">
          <defs>
            <linearGradient id={`${id}-core`} x1="0%" y1="100%" x2="75%" y2="0%">
              <stop stopColor="var(--z3-purple)" />
              <stop offset=".36" stopColor="var(--z3-cyan)" />
              <stop offset=".7" stopColor="var(--z3-cyan-soft)" />
              <stop offset="1" stopColor="var(--z3-cyan)" />
            </linearGradient>
            <filter id={`${id}-heat`} x="-20%" y="-15%" width="140%" height="130%">
              <feTurbulence type="fractalNoise" baseFrequency=".021 .045" numOctaves="2" seed="12" result="heat" />
              <feDisplacementMap in="SourceGraphic" in2="heat" scale="25" xChannelSelector="R" yChannelSelector="G" />
            </filter>
            <filter id={`${id}-glow`} x="-20%" y="-15%" width="140%" height="130%">
              <feGaussianBlur stdDeviation="13" />
            </filter>
          </defs>
          <g className="z3-neon-fill" fill="none" stroke={`url(#${id}-core)`} strokeLinecap="round">
            <path d={FLAME} strokeWidth="62" opacity=".68" filter={`url(#${id}-glow)`} />
            <g filter={`url(#${id}-heat)`}>
              <path d={FLAME} strokeWidth="24" opacity=".78" />
              <path d={FLAME} stroke="var(--z3-cyan-soft)" strokeWidth="6" />
              {WISPS.map((d, i) => (
                <path key={d} d={d} stroke="none" fill={`url(#${id}-core)`} className="z3-neon-wisp" style={{ '--z3-wisp-delay': `${i * 90}ms` } as CSSProperties} />
              ))}
            </g>
          </g>
          {EMBERS.map(([cx, cy, r, delay]) => (
            <circle key={delay} cx={cx} cy={cy} r={r} fill="var(--z3-cyan-soft)" className="z3-neon-ember" style={{ animationDelay: `${delay}ms`, '--z3-drift': `${delay % 3 === 0 ? 34 : -24}px` } as CSSProperties} />
          ))}
        </svg>}
      </div>
    </div>
  );
}

export function LandingHero({ footer }: { footer?: ReactNode }) {
  return (
    <main className="flex min-h-[100dvh] flex-col bg-[var(--z3-graphite)] text-[#e9e9ed]" data-testid="landing">
      <section className="relative isolate flex min-h-[100dvh] flex-1 flex-col overflow-hidden" aria-labelledby="landing-title">
        <NeonArtwork priority />
        <div className="z3-hero-shade pointer-events-none absolute inset-0 z-[2]" aria-hidden="true" />

        <header className="relative z-10 mx-auto flex w-full max-w-[1240px] items-center justify-between px-6 py-6 md:px-10">
          <Link href="/" aria-label="Zero3 PRO — início" className="inline-flex items-center rounded-md no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--z3-cyan)]" data-testid="link-brand-home">
            <BrandLogo tone="dark" height={26} />
          </Link>
          <Link href="/sign-in" className="inline-flex min-h-11 items-center rounded-full border border-white/25 px-5 py-2.5 text-sm font-semibold text-[#e9e9ed] transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--z3-cyan)]" data-testid="link-sign-in">
            Entrar
          </Link>
        </header>

        <div className="relative z-10 mx-auto flex w-full max-w-[1240px] flex-1 items-end px-6 pb-14 md:items-center md:px-10 md:pb-24">
          <div className="max-w-[520px]">
            <p className="eyebrow mb-5 inline-flex items-center gap-2 text-[10px] font-bold text-[#e9e9ed]/75">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--z3-cyan)]" /> ferramenta privada da equipe
            </p>
            <h1 id="landing-title" className="font-[family-name:var(--app-font-serif)] text-[clamp(2.6rem,6vw,4.6rem)] font-extrabold leading-[1] tracking-[-.06em] text-white">
              Gestor <span className="text-[var(--z3-cyan)]">Zero3</span> PRO
            </h1>
            <p className="mt-5 max-w-[440px] text-[17px] leading-7 text-[#e9e9ed]/85">
              Vendas, metas e rotina da equipe em um só lugar
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
              <Link
                href="/sign-in"
                className="inline-flex items-center gap-3 rounded-full bg-[var(--z3-cyan)] px-6 py-3.5 text-sm font-extrabold text-[var(--z3-graphite)] transition hover:bg-[var(--z3-cyan-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
                data-testid="link-enter-gestor"
              >
                Entrar no Gestor <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#e9e9ed]/70"><LockKeyhole size={14} aria-hidden="true" /> Acesso somente para convidados</span>
            </div>
          </div>
        </div>
        {footer}
      </section>
    </main>
  );
}
