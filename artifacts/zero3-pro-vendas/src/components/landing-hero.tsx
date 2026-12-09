import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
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
const SEEN_KEY = 'z3.abertura.vista';
const BURN_MS = 900;

/** Primeira visita da sessão e sem movimento reduzido. Marca como vista na hora. */
function shouldPlayIntro(): boolean {
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    if (sessionStorage.getItem(SEEN_KEY)) return false;
    sessionStorage.setItem(SEEN_KEY, '1');
    return true;
  } catch {
    return false; // sem sessionStorage: mostra a versão final
  }
}

const EMBERS: Array<{ top: string; left: number; size: number; delay: number; dx: number; dy: number }> = [
  { top: '14%', left: 18, size: 3, delay: 80, dx: 26, dy: -54 },
  { top: '27%', left: 6, size: 2, delay: 220, dx: 34, dy: -70 },
  { top: '41%', left: 24, size: 3, delay: 140, dx: 18, dy: -48 },
  { top: '55%', left: 10, size: 2, delay: 300, dx: 30, dy: -66 },
  { top: '68%', left: 28, size: 3, delay: 60, dx: 22, dy: -58 },
  { top: '80%', left: 14, size: 2, delay: 260, dx: 36, dy: -62 },
  { top: '91%', left: 22, size: 2, delay: 180, dx: 20, dy: -44 },
];

function BurnIntro({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    // Garante a remoção mesmo se o navegador não disparar animationend.
    const t = window.setTimeout(onDone, BURN_MS * 2 + 400);
    return () => window.clearTimeout(t);
  }, [onDone]);
  const style = { '--z3-burn-ms': `${BURN_MS}ms` } as CSSProperties;
  return (
    <div className="pointer-events-none absolute inset-0 z-[1] overflow-hidden" aria-hidden="true" style={style} data-testid="landing-burn">
      <div className="z3-burn-cover absolute inset-0" onAnimationEnd={onDone} />
      <div className="z3-burn-flame absolute inset-y-0 left-0 w-full">
        <svg className="absolute inset-y-0 -left-[110px] h-full w-[220px]" viewBox="0 0 220 900" preserveAspectRatio="none">
          <defs>
            <linearGradient id="z3-flame-core" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#04bedf" stopOpacity="0" />
              <stop offset=".35" stopColor="#04bedf" stopOpacity=".55" />
              <stop offset=".5" stopColor="#c9f6ff" stopOpacity=".9" />
              <stop offset=".62" stopColor="#1fa8ff" stopOpacity=".6" />
              <stop offset="1" stopColor="#8455ea" stopOpacity="0" />
            </linearGradient>
            <filter id="z3-flame-wide" x="-50%" y="-5%" width="200%" height="110%"><feGaussianBlur stdDeviation="10" /></filter>
            <filter id="z3-flame-soft" x="-50%" y="-5%" width="200%" height="110%"><feGaussianBlur stdDeviation="3" /></filter>
          </defs>
          <path filter="url(#z3-flame-wide)" fill="#04bedf" fillOpacity=".45" d="M40 0 C120 80 20 170 90 260 S30 430 100 520 S40 700 96 800 S70 870 80 900 L180 900 C160 820 200 740 160 650 S206 480 150 390 S200 210 140 120 S170 40 150 0 Z" />
          <path filter="url(#z3-flame-soft)" fill="url(#z3-flame-core)" d="M70 0 C120 90 56 170 98 260 S66 420 104 520 S64 700 100 800 S88 870 92 900 L136 900 C128 820 152 760 128 660 S156 500 130 400 S150 220 124 130 S134 40 128 0 Z" />
          <path fill="none" stroke="#9cecfb" strokeOpacity=".8" strokeWidth="2.5" d="M100 0 C126 110 84 190 114 300 S88 470 116 560 S90 740 112 900" />
          <path fill="none" stroke="#04bedf" strokeOpacity=".6" strokeWidth="1.5" d="M84 60 C60 120 104 160 88 220 M120 420 C146 470 108 520 132 580 M96 690 C74 740 112 780 94 840" />
        </svg>
        {EMBERS.map((e, i) => (
          <span
            key={i}
            className="z3-ember absolute rounded-full bg-[#5fe0f7]"
            style={{ top: e.top, left: e.left, width: e.size, height: e.size, animationDelay: `${e.delay}ms`, boxShadow: '0 0 6px #04bedf', '--dx': `${e.dx}px`, '--dy': `${e.dy}px` } as CSSProperties}
          />
        ))}
      </div>
    </div>
  );
}

export function LandingHero({ footer }: { footer?: ReactNode }) {
  const [playIntro, setPlayIntro] = useState(false);
  const [artOk, setArtOk] = useState(true);
  const [artLoaded, setArtLoaded] = useState(false);
  useEffect(() => {
    if (!shouldPlayIntro()) return;
    setPlayIntro(true);
    // Arte lenta (rede ruim): não segura a página; mostra a versão final.
    const t = window.setTimeout(() => setPlayIntro((on) => (on && !artLoadedRef.current ? false : on)), 1500);
    return () => window.clearTimeout(t);
  }, []);
  const artLoadedRef = useRef(false);
  // Referência estável: o temporizador de segurança do BurnIntro não reinicia a cada render.
  const endIntro = useCallback(() => setPlayIntro(false), []);

  return (
    <main className="flex min-h-[100dvh] flex-col bg-[var(--z3-graphite)] text-[#e9e9ed]" data-testid="landing">
      <section className="relative isolate flex min-h-[100dvh] flex-1 flex-col overflow-hidden" aria-labelledby="landing-title">
        {artOk ? (
          <img
            src={ART_SRC}
            alt=""
            aria-hidden="true"
            decoding="async"
            fetchPriority="high"
            onLoad={() => { artLoadedRef.current = true; setArtLoaded(true); }}
            onError={() => { setArtOk(false); setPlayIntro(false); }}
            className="z3-hero-art pointer-events-none absolute inset-0 -z-10 h-full w-full select-none"
            data-testid="landing-art"
          />
        ) : null}
        {playIntro && artLoaded ? <BurnIntro onDone={endIntro} /> : null}
        <div className="z3-hero-shade pointer-events-none absolute inset-0 z-[2]" aria-hidden="true" />

        <header className="relative z-10 mx-auto flex w-full max-w-[1240px] items-center justify-between px-6 py-6 md:px-10">
          <Link href="/" aria-label="Zero3 PRO — início" className="inline-flex items-center rounded-md no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--z3-cyan)]" data-testid="link-brand-home">
            <BrandLogo tone="dark" height={26} />
          </Link>
          <Link href="/sign-in" className="rounded-full border border-white/25 px-5 py-2.5 text-sm font-semibold text-[#e9e9ed] transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--z3-cyan)]" data-testid="link-sign-in">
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
