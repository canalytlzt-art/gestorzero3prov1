import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Eye, LogIn, Smartphone } from 'lucide-react';
import { useTimer } from '../context';
import { Card, EmptyState, ErrorNote, Field, PageHeader } from '../components/ui';

const appBase = import.meta.env.BASE_URL.replace(/\/$/, '');

/**
 * Treino dos alunos → Visualizar como aluno (29/12/2026).
 * Mostra o app do aluno escolhido dentro de um celular, como o aluno vê: treino do dia, calendário, timer, PR e perfil.
 * Somente leitura: o servidor recusa qualquer gravação feita pela prévia. Na prévia local usa a aluna fictícia.
 */
export function StudentPreviewPage() {
  const { backend } = useTimer();
  const demo = backend.kind === 'demo';
  const students = useQuery({ queryKey: ['timer', backend.kind, 'students'], queryFn: () => backend.listStudents(), enabled: !demo });
  const active = (students.data ?? []).filter((s) => s.active);
  const [picked, setPicked] = useState('');
  const studentId = picked || active[0]?.id || '';
  const src = demo ? `${appBase}/demo/aluno` : studentId ? `${appBase}/aluno/previa?aluno=${encodeURIComponent(studentId)}` : null;
  const loginHref = demo ? `${appBase}/demo/aluno/entrar` : `${appBase}/aluno/entrar`;

  return (
    <div className="space-y-4" data-testid="student-preview-page">
      <PageHeader eyebrow="treino dos alunos" title="Visualizar como aluno">
        O app do aluno exatamente como ele vê no celular. É só para conferir: nada do que for tocado aqui é salvo em nome do aluno.
      </PageHeader>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="space-y-3">
          <Card>
            <p className="flex items-center gap-2 font-bold"><Eye size={16} className="text-[var(--z3-purple)]" /> Aluno da prévia</p>
            {demo ? (
              <p className="mt-2 text-sm text-[var(--z3-text-2)]">Na prévia local aparece a aluna fictícia da demonstração.</p>
            ) : active.length ? (
              <Field label="Ver o app como">
                <select className="z3-input" value={studentId} onChange={(e) => setPicked(e.target.value)} data-testid="preview-student">
                  {active.map((s) => <option key={s.id} value={s.id}>{s.displayName}{s.linked ? '' : ' (ainda não entrou)'}</option>)}
                </select>
              </Field>
            ) : students.isLoading ? <div className="skeleton mt-2 h-10 rounded-xl" /> : (
              <EmptyState title="Nenhum aluno ativo">Cadastre um aluno em Área do profissional → Alunos para ver o app como ele.</EmptyState>
            )}
            <ErrorNote error={students.error} />
            <ul className="mt-3 space-y-1.5 text-xs text-[var(--z3-text-3)]">
              <li>• Mostra o treino do dia, o calendário, o Timer, o PR e o perfil do aluno escolhido.</li>
              <li>• Marcar treino, comentar e salvar PR ficam bloqueados na prévia (somente leitura).</li>
              <li>• O celular ao lado tem o tamanho de um iPhone (390 × 780).</li>
            </ul>
          </Card>
          <Card>
            <p className="flex items-center gap-2 font-bold"><LogIn size={16} className="text-[var(--z3-cyan-ink)]" /> Login do aluno</p>
            <p className="mt-1 text-sm text-[var(--z3-text-2)]">Página só de login: o cadastro é feito pela equipe (e-mail do aluno em Área do profissional → Alunos). Envie este endereço para os alunos.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <a className="z3-btn z3-btn-primary" href={loginHref} target="_blank" rel="noreferrer" data-testid="open-student-login"><LogIn size={15} /> Abrir login do aluno</a>
              {src ? <a className="z3-btn z3-btn-ghost" href={src} target="_blank" rel="noreferrer" data-testid="open-student-preview"><ExternalLink size={15} /> Abrir a prévia em outra aba</a> : null}
            </div>
          </Card>
        </div>
        <div className="flex justify-center">
          <div className="relative rounded-[46px] border-[10px] border-[#1b1e27] bg-[#1b1e27] shadow-[0_30px_60px_-30px_rgba(23,26,34,0.6)]" data-testid="student-preview-phone">
            <div className="absolute left-1/2 top-1.5 z-10 h-5 w-24 -translate-x-1/2 rounded-full bg-[#1b1e27]" aria-hidden />
            {src ? (
              <iframe key={src} title="App do aluno (prévia)" src={src} className="block h-[780px] w-[390px] max-w-[calc(100vw-56px)] rounded-[36px] bg-white" data-testid="student-preview-frame" />
            ) : (
              <div className="grid h-[780px] w-[390px] max-w-[calc(100vw-56px)] place-items-center rounded-[36px] bg-[var(--z3-surface-2)] p-6 text-center text-sm text-[var(--z3-text-3)]"><span><Smartphone className="mx-auto mb-2" />Escolha um aluno para ver o app.</span></div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
