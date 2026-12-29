import type { ReactNode } from 'react';
import { CalendarDays, Dumbbell, Timer, Trophy } from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

/**
 * Login do aluno (29/12/2026): só entrar — o cadastro é feito pela equipe (e-mail do aluno em Alunos).
 * Pensado para o celular; no computador mostra a apresentação ao lado. O formulário vem de fora
 * (Clerk no app real; formulário fictício na prévia local).
 */
export function StudentLoginScreen({ form, footnote }: { form: ReactNode; footnote?: ReactNode }) {
  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-[#15171d] text-white" data-testid="student-login">
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-[#04bedf]/25 blur-3xl" />
        <div className="absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-[#8455ea]/30 blur-3xl" />
        <img src={`${basePath}/brand/zero3-03-grafismo.svg`} alt="" className="absolute left-1/2 top-[18%] w-[min(88vw,560px)] -translate-x-1/2 opacity-[0.06]" />
      </div>
      <div className="relative mx-auto grid min-h-[100dvh] max-w-5xl items-center gap-8 px-5 py-8 lg:grid-cols-2 lg:gap-14">
        <section className="text-center lg:text-left">
          <div className="flex justify-center lg:justify-start"><BrandLogo tone="dark" height={34} /></div>
          <p className="mt-6 text-[11px] font-extrabold uppercase tracking-[0.22em] text-[#04bedf]">área do aluno</p>
          <h1 className="mt-2 font-[family-name:var(--z3-font-display)] text-[clamp(2rem,7vw,3.2rem)] font-extrabold leading-[1.02] tracking-[-0.05em]">
            Seu treino na palma da mão<span className="text-[#8455ea]">.</span>
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-white/70 lg:mx-0">Entre com o e-mail que você passou para a equipe Zero3 PRO.</p>
          <ul className="mx-auto mt-5 hidden max-w-md grid-cols-2 gap-2 text-left text-xs font-semibold text-white/80 sm:grid lg:mx-0">
            {[
              [Dumbbell, 'Treino do dia'],
              [CalendarDays, 'Calendário de treinos'],
              [Timer, 'Timer com TV'],
              [Trophy, 'PR e cargas sugeridas'],
            ].map(([Icon, label]) => {
              const I = Icon as typeof Dumbbell;
              return <li key={label as string} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2"><I size={15} className="text-[#04bedf]" /> {label as string}</li>;
            })}
          </ul>
        </section>
        <section className="mx-auto w-full max-w-sm">
          <div className="rounded-[28px] border border-white/10 bg-white p-1 text-[var(--z3-text)] shadow-[0_30px_60px_-30px_rgba(0,0,0,0.7)]" data-testid="student-login-card">
            {form}
          </div>
          <p className="mt-4 text-center text-xs text-white/55">{footnote ?? 'Ainda não tem acesso? Fale com o seu professor: o cadastro é feito pela equipe.'}</p>
        </section>
      </div>
    </main>
  );
}

/** Formulário fictício da prévia local (sem Clerk): mostra o visual e entra no app do aluno da demonstração. */
export function DemoStudentLoginForm({ onEnter }: { onEnter: () => void }) {
  return (
    <form className="space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); onEnter(); }} data-testid="demo-student-login-form">
      <p className="text-lg font-extrabold">Entrar</p>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">E-mail<input className="z3-input" type="email" defaultValue="aluna.demo@example.invalid" autoComplete="off" /></label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">Senha<input className="z3-input" type="password" defaultValue="demonstracao" autoComplete="off" /></label>
      <button className="z3-btn z3-btn-primary w-full" type="submit" data-testid="demo-student-login-submit">Entrar</button>
      <p className="text-center text-[11px] text-[var(--z3-text-3)]">Prévia local: dados fictícios, sem login de verdade.</p>
    </form>
  );
}
