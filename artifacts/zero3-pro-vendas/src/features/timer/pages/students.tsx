import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Eye, EyeOff, KeyRound, Maximize2, MessageCircle, PlayCircle, Plus, Send, Trash2, Users, Video } from 'lucide-react';
import { addDays, categoryLabel, zonedParts, type ProgramContent } from '@workspace/timer-engine';
import { useTimer } from '../context';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field, PageHeader } from '../components/ui';
import { SegmentedControl, StatTile } from '../components/ds';
import type { LibraryVideo, Student, StudentGroup, WorkoutAssignment, WorkoutStatus } from '../backend/types';
import { VideoLink, VideoOverlay, WorkoutTablet, videoEmbedUrl } from '../components/workout-tablet';
import { StudentWorkoutLibrary, isStudentWorkout } from '../components/student-workout-builder';

const fmtDate = (d: string) => d.split('-').reverse().slice(0, 2).join('/');
export const STATUS_LABEL: Record<WorkoutStatus, string> = { done: 'Fez', missed: 'Não fez', pending: 'Pendente' };
export const STATUS_CLASS: Record<WorkoutStatus, string> = {
  done: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  missed: 'bg-red-50 text-red-700 border-red-200',
  pending: 'bg-[var(--z3-surface-2,#f3f5f8)] text-[var(--z3-text-2)] border-[var(--z3-border)]',
};

/** Alunos, grupos e treinos enviados pelos professores (o aluno vê no app dele). */
export function StudentsPage() {
  const { backend } = useTimer();
  const [tab, setTab] = useState<'treinos' | 'criar' | 'alunos' | 'grupos' | 'videos'>('treinos');
  // "Enviar" num treino de aluno abre o envio já com o treino escolhido.
  const [sendTemplate, setSendTemplate] = useState<{ id: string; n: number } | null>(null);
  const students = useQuery({ queryKey: ['timer', backend.kind, 'students'], queryFn: () => backend.listStudents() });
  const groups = useQuery({ queryKey: ['timer', backend.kind, 'student-groups'], queryFn: () => backend.listStudentGroups() });
  return (
    <div data-testid="students-page">
      <PageHeader eyebrow="timer · alunos" title="Alunos e treinos">
        Cadastre o aluno pelo e-mail: ao entrar no Gestor com esse e-mail ele vê só o app do aluno, com o treino do dia e o calendário.
        Quem não marcar o treino no dia aparece aqui como <b>Não fez</b>.
      </PageHeader>
      <div className="mb-4">
        <SegmentedControl<"treinos" | "criar" | "alunos" | "grupos" | "videos"> label="Seção" value={tab} onChange={setTab} options={[{ value: 'treinos', label: 'Treinos enviados' }, { value: 'criar', label: 'Treinos de aluno' }, { value: 'alunos', label: 'Alunos' }, { value: 'grupos', label: 'Grupos' }, { value: 'videos', label: 'Vídeos' }]} />
      </div>
      <ErrorNote error={students.error ?? groups.error} />
      {tab === 'treinos' ? <WorkoutsTab key={sendTemplate?.n ?? 0} students={students.data ?? []} groups={groups.data ?? []} initialTemplateId={sendTemplate?.id ?? null} /> : null}
      {tab === 'criar' ? <StudentWorkoutLibrary onSend={(id) => { setSendTemplate({ id, n: Date.now() }); setTab('treinos'); }} /> : null}
      {tab === 'alunos' ? <StudentsTab students={students.data ?? []} groups={groups.data ?? []} /> : null}
      {tab === 'grupos' ? <GroupsTab students={students.data ?? []} groups={groups.data ?? []} /> : null}
      {tab === 'videos' ? <VideosTab /> : null}
    </div>
  );
}

function WorkoutsTab({ students, groups, initialTemplateId }: { students: Student[]; groups: StudentGroup[]; initialTemplateId: string | null }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const today = zonedParts(Date.now()).date;
  const from = addDays(today, -14);
  const to = addDays(today, 14);
  const workouts = useQuery({ queryKey: ['timer', backend.kind, 'workouts', from, to], queryFn: () => backend.listWorkouts(from, to) });
  const cancel = useMutation({ mutationFn: (id: string) => backend.cancelWorkout(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'workouts'] }) });
  const active = (workouts.data ?? []).filter((w) => w.status === 'active');
  const recs = active.flatMap((w) => w.recipients);
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_minmax(0,1fr)] [&>*]:min-w-0">
      <SendWorkoutCard students={students} groups={groups} initialTemplateId={initialTemplateId} />
      <div>
        <div className="mb-3 grid grid-cols-3 gap-2">
          <StatTile label="Fizeram" value={String(recs.filter((r) => r.status === 'done').length)} tone="cyan" testId="stat-workouts-done" />
          <StatTile label="Não fizeram" value={String(recs.filter((r) => r.status === 'missed').length)} tone="danger" testId="stat-workouts-missed" />
          <StatTile label="Pendentes" value={String(recs.filter((r) => r.status === 'pending').length)} testId="stat-workouts-pending" />
        </div>
        <ErrorNote error={workouts.error ?? cancel.error} />
        {active.length === 0 && !workouts.isLoading ? <EmptyState icon={<Send size={20} />} title="Nenhum treino enviado nos últimos 14 dias" /> : null}
        <div className="space-y-2" data-testid="workouts-list">
          {active.map((w) => <WorkoutRow key={w.id} w={w} today={today} onCancel={() => cancel.mutate(w.id)} />)}
        </div>
      </div>
    </div>
  );
}

function WorkoutRow({ w, today, onCancel }: { w: WorkoutAssignment; today: string; onCancel: () => void }) {
  const { backend } = useTimer();
  const [open, setOpen] = useState(false);
  const [tablet, setTablet] = useState(false);
  const [video, setVideo] = useState<WorkoutAssignment['videos'][number] | null>(null);
  const done = w.recipients.filter((r) => r.status === 'done').length;
  return (
    <Card className="!p-3" data-testid="workout-row">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-lg px-2 py-0.5 text-xs font-bold ${w.date === today ? 'bg-[var(--z3-cyan)] text-white' : 'bg-[var(--z3-surface-2,#f3f5f8)]'}`}>{w.date === today ? 'Hoje' : fmtDate(w.date)}</span>
        <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(!open)}>
          <p className="truncate text-sm font-extrabold">{w.title}</p>
          <p className="text-xs text-[var(--z3-text-3)]">{w.targetType === 'group' ? 'Grupo' : 'Aluno'}: {w.targetName} · {done}/{w.recipients.length} fizeram{w.createdByName ? ` · por ${w.createdByName}` : ''}</p>
        </button>
        <button className="z3-btn !min-h-8 !text-xs" onClick={() => setTablet(true)} data-testid="button-open-tablet-staff"><Maximize2 size={13} /> Abrir{w.commentCount ? <span className="ml-1 inline-flex items-center gap-0.5 text-[var(--z3-purple-ink,#6a3bd6)]"><MessageCircle size={12} />{w.commentCount}</span> : null}</button>
        {w.date >= today ? <ConfirmButton onConfirm={onCancel} confirmLabel="Cancelar envio?" testId="button-cancel-workout">Cancelar</ConfirmButton> : null}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {w.recipients.map((r) => (
          <span key={r.studentId} className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_CLASS[r.status]}`} title={r.comment ?? undefined} data-testid={`recipient-${r.status}`}>
            {r.name.split(' ')[0]} · {STATUS_LABEL[r.status]}{r.comment ? ' 💬' : ''}
          </span>
        ))}
      </div>
      {w.videos.length ? <div className="mt-2 flex flex-wrap gap-1.5">{w.videos.map((v, i) => <VideoLink key={`${v.url}-${i}`} video={{ title: v.blockLabel ? `${v.title} · ${v.blockLabel}` : v.title, url: v.url }} onOpen={() => setVideo(v)} />)}</div> : null}
      {open ? <WorkoutBody notes={w.notes} content={w.content} /> : null}
      {video ? <VideoOverlay video={video} onClose={() => setVideo(null)} /> : null}
      {tablet ? (
        <WorkoutTablet
          workoutId={w.id}
          as="staff"
          backend={backend}
          title={w.title}
          subtitle={`${w.date === today ? 'Hoje' : fmtDate(w.date)} · ${w.targetType === 'group' ? 'Grupo' : 'Aluno'}: ${w.targetName} · ${done}/${w.recipients.length} fizeram`}
          notes={w.notes}
          content={w.content}
          videos={w.videos}
          onClose={() => setTablet(false)}
        />
      ) : null}
    </Card>
  );
}

/** Mesmo conteúdo que aparece na aula (etapas e movimentos), sem cronômetro. */
export function WorkoutBody({ notes, content }: { notes: string; content: ProgramContent | null }) {
  return (
    <div className="mt-3 space-y-2 text-sm">
      {notes ? <p className="whitespace-pre-wrap rounded-xl bg-[var(--z3-surface-2,#f3f5f8)] p-3">{notes}</p> : null}
      {(content?.blocks ?? []).map((b, i) => (
        <div key={b.id} className="rounded-xl border border-[var(--z3-border)] p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--z3-cyan-ink)]">{String(i + 1).padStart(2, '0')} · {categoryLabel(b)}</p>
          <p className="font-extrabold">{b.name || 'Etapa'}</p>
          {b.description ? <p className="mt-1 whitespace-pre-wrap text-[var(--z3-text-2)]">{b.description}</p> : null}
          {b.movements.length ? (
            <ul className="mt-1 list-disc pl-5">
              {b.movements.map((m) => <li key={m.id}>{[m.reps, m.name, m.load].filter(Boolean).join(' ')}</li>)}
            </ul>
          ) : null}
          {b.variants.rx || b.variants.scaled || b.variants.beginner ? (
            <p className="mt-1 text-xs text-[var(--z3-text-3)]">{[b.variants.rx && `RX: ${b.variants.rx}`, b.variants.scaled && `Scaled: ${b.variants.scaled}`, b.variants.beginner && `Iniciante: ${b.variants.beginner}`].filter(Boolean).join(' · ')}</p>
          ) : null}
        </div>
      ))}
      {content?.publicNotes ? <p className="whitespace-pre-wrap text-xs text-[var(--z3-text-3)]">{content.publicNotes}</p> : null}
    </div>
  );
}

function SendWorkoutCard({ students, groups, initialTemplateId }: { students: Student[]; groups: StudentGroup[]; initialTemplateId: string | null }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const today = zonedParts(Date.now()).date;
  const [date, setDate] = useState(today);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [target, setTarget] = useState('');
  const [source, setSource] = useState<'texto' | 'programa' | 'modelo'>(initialTemplateId ? 'modelo' : 'programa');
  const [templateId, setTemplateId] = useState(initialTemplateId ?? '');
  const [ok, setOk] = useState<string | null>(null);
  const [videos, setVideos] = useState<Array<{ title: string; url: string; blockId: string | null }>>([]);
  const [pickVideo, setPickVideo] = useState('');
  const [pickBlock, setPickBlock] = useState('');
  const library = useQuery({ queryKey: ['timer', backend.kind, 'videos'], queryFn: () => backend.listVideos() });
  const programs = useQuery({ queryKey: ['timer', backend.kind, 'programs', date, date], queryFn: () => backend.listPrograms(date, date), enabled: source === 'programa' });
  const templates = useQuery({ queryKey: ['timer', backend.kind, 'templates'], queryFn: () => backend.listTemplates(), enabled: source === 'modelo', retry: false });
  const dayProgram = (programs.data ?? []).find((p) => p.status === 'published' && p.kind === 'main') ?? (programs.data ?? []).find((p) => p.status === 'published');
  const content: ProgramContent | null = source === 'programa' ? dayProgram?.content ?? null : source === 'modelo' ? (templates.data ?? []).find((t) => t.id === templateId)?.content ?? null : null;
  const [type, id] = target.split(':') as ['student' | 'group', string];
  const send = useMutation({
    mutationFn: () => backend.createWorkout({ date, title: title.trim() || (source === 'programa' ? dayProgram?.title ?? '' : ''), notes, content, targetType: type, targetId: id, videos: videos.filter((v) => !v.blockId || content?.blocks.some((b) => b.id === v.blockId)) }),
    onSuccess: (w) => {
      setOk(`Enviado para ${w.targetName} (${w.recipients.length} aluno${w.recipients.length === 1 ? '' : 's'}).`);
      setTitle('');
      setNotes('');
      setVideos([]);
      qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'workouts'] });
    },
  });
  const missing = !target ? 'Escolha o aluno ou o grupo.' : source === 'programa' && !dayProgram ? 'Não há programação publicada nesta data.' : source === 'modelo' && !content ? 'Escolha um modelo.' : source === 'texto' && !notes.trim() ? 'Escreva o treino.' : null;
  return (
    <Card data-testid="send-workout">
      <p className="mb-3 text-sm font-extrabold">Enviar treino</p>
      <div className="space-y-3">
        <Field label="Para quem">
          <select className="z3-input" value={target} onChange={(e) => setTarget(e.target.value)} data-testid="workout-target">
            <option value="">Escolha…</option>
            <optgroup label="Grupos">{groups.filter((g) => g.active).map((g) => <option key={g.id} value={`group:${g.id}`}>{g.name} ({g.studentIds.length})</option>)}</optgroup>
            <optgroup label="Alunos">{students.filter((s) => s.active).map((s) => <option key={s.id} value={`student:${s.id}`}>{s.displayName}</option>)}</optgroup>
          </select>
        </Field>
        <Field label="Data do treino" hint="O aluno marca como feito até o fim deste dia.">
          <input type="date" className="z3-input" value={date} min={addDays(today, -1)} onChange={(e) => setDate(e.target.value)} data-testid="workout-date" />
        </Field>
        <Field label="Treino">
          <SegmentedControl<"texto" | "programa" | "modelo"> label="Origem do treino" value={source} onChange={setSource} options={[{ value: 'programa', label: 'Do dia (aula)' }, { value: 'modelo', label: 'Biblioteca' }, { value: 'texto', label: 'Escrever' }]} />
        </Field>
        {source === 'programa' ? <p className="text-xs text-[var(--z3-text-3)]" data-testid="workout-day-program">{dayProgram ? `Programação publicada: ${dayProgram.title} (${dayProgram.content.blocks.length} etapas). O aluno vê como aparece na aula, sem as notas da equipe.` : 'Não há programação publicada nesta data.'}</p> : null}
        {source === 'modelo' ? (
          <select className="z3-input" value={templateId} onChange={(e) => setTemplateId(e.target.value)} data-testid="workout-template">
            <option value="">Escolha um modelo…</option>
            <optgroup label="Treinos de aluno">{(templates.data ?? []).filter(isStudentWorkout).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
            <optgroup label="Biblioteca geral">{(templates.data ?? []).filter((t) => t.kind !== 'quick_timer' && !isStudentWorkout(t)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
          </select>
        ) : null}
        <Field label="Título">
          <input className="z3-input" value={title} maxLength={80} placeholder={source === 'programa' ? dayProgram?.title ?? 'WOD do dia' : 'Ex.: WOD do dia'} onChange={(e) => setTitle(e.target.value)} data-testid="workout-title" />
        </Field>
        <Field label={source === 'texto' ? 'Treino' : 'Observações para o aluno (opcional)'}>
          <textarea className="z3-input min-h-24" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} placeholder={source === 'texto' ? 'Ex.: 5 rounds: 10 burpees, 15 air squats, 200 m corrida' : ''} data-testid="workout-notes" />
        </Field>
        <Field label="Vídeos demonstrativos (opcional)" hint="Da biblioteca (aba Vídeos). O aluno vê um link roxo com o título e assiste por cima do treino.">
          <div className="space-y-2" data-testid="workout-videos">
            <div className="flex flex-wrap gap-2">
              <select className="z3-input min-w-0 flex-1" value={pickVideo} onChange={(e) => setPickVideo(e.target.value)} data-testid="workout-video-pick">
                <option value="">{(library.data ?? []).some((v) => v.active) ? 'Escolha um vídeo…' : 'Biblioteca vazia: cadastre na aba Vídeos'}</option>
                {(library.data ?? []).filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
              </select>
              <select className="z3-input min-w-0 flex-1" value={pickBlock} onChange={(e) => setPickBlock(e.target.value)} aria-label="Etapa do vídeo" data-testid="workout-video-block">
                <option value="">Treino todo</option>
                {(content?.blocks ?? []).map((b, i) => <option key={b.id} value={b.id}>{String(i + 1).padStart(2, '0')} · {b.name.trim() || categoryLabel(b)}</option>)}
              </select>
              <button
                type="button"
                className="z3-btn"
                disabled={!pickVideo || videos.length >= 20}
                onClick={() => {
                  const v = library.data?.find((x) => x.id === pickVideo);
                  if (!v) return;
                  setVideos([...videos, { title: v.title, url: v.url, blockId: pickBlock || null }]);
                  setPickVideo('');
                }}
                data-testid="button-attach-video"
              >
                <Plus size={14} /> Anexar
              </button>
            </div>
            {videos.length ? (
              <ul className="space-y-1">
                {videos.map((v, i) => {
                  const block = v.blockId ? content?.blocks.find((b) => b.id === v.blockId) : null;
                  return (
                    <li key={`${v.url}-${i}`} className="flex items-center gap-2 text-xs">
                      <PlayCircle size={14} className="shrink-0 text-[var(--z3-purple,#8455ea)]" />
                      <span className="min-w-0 flex-1 truncate font-semibold">{v.title}</span>
                      <span className="shrink-0 text-[var(--z3-text-3)]">{v.blockId ? (block ? block.name.trim() || categoryLabel(block) : 'etapa fora deste treino') : 'treino todo'}</span>
                      <button type="button" className="grid h-7 w-7 place-items-center rounded-full hover:bg-red-50" onClick={() => setVideos(videos.filter((_, j) => j !== i))} aria-label={`Remover ${v.title}`}><Trash2 size={13} /></button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        </Field>
        <ErrorNote error={send.error} />
        {ok ? <p className="text-xs font-semibold text-emerald-700" role="status">{ok}</p> : null}
        <button className="z3-btn z3-btn-primary w-full" disabled={!!missing || send.isPending || (!title.trim() && source !== 'programa')} onClick={() => { setOk(null); send.mutate(); }} data-testid="button-send-workout">
          <Send size={15} /> {missing ?? (!title.trim() && source !== 'programa' ? 'Informe o título' : 'Enviar treino')}
        </button>
      </div>
    </Card>
  );
}

function StudentsTab({ students, groups }: { students: Student[]; groups: StudentGroup[] }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Partial<Student> & { groupIds: string[] }>({ groupIds: [] });
  const [query, setQuery] = useState('');
  const save = useMutation({
    mutationFn: () => backend.saveStudent({ id: edit.id, displayName: edit.displayName ?? '', email: edit.email ?? '', active: edit.active ?? true, groupIds: edit.groupIds }),
    onSuccess: (saved) => {
      // Depois de cadastrar, o formulário fica no aluno salvo para já criar o acesso ao app.
      setEdit(edit.id ? { groupIds: [] } : { ...saved });
      qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'students'] });
      qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'student-groups'] });
    },
  });
  const shown = useMemo(() => students.filter((s) => `${s.displayName} ${s.email}`.toLowerCase().includes(query.toLowerCase())), [students, query]);
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_minmax(0,1fr)] [&>*]:min-w-0">
      <Card data-testid="student-form">
        <p className="mb-3 text-sm font-extrabold">{edit.id ? 'Editar aluno' : 'Cadastrar aluno'}</p>
        <div className="space-y-3">
          <Field label="Nome"><input className="z3-input" value={edit.displayName ?? ''} maxLength={80} onChange={(e) => setEdit({ ...edit, displayName: e.target.value })} data-testid="student-name" /></Field>
          <Field label="E-mail" hint="O aluno entra no Gestor com este e-mail (verificado) e vê só o app do aluno."><input type="email" className="z3-input" value={edit.email ?? ''} maxLength={160} onChange={(e) => setEdit({ ...edit, email: e.target.value })} data-testid="student-email" /></Field>
          <Field label="Grupos">
            <div className="flex flex-wrap gap-1.5">
              {groups.filter((g) => g.active).map((g) => {
                const on = edit.groupIds.includes(g.id);
                return <button key={g.id} type="button" className="z3-chip" aria-pressed={on} onClick={() => setEdit({ ...edit, groupIds: on ? edit.groupIds.filter((x) => x !== g.id) : [...edit.groupIds, g.id] })}>{g.name}</button>;
              })}
              {groups.length === 0 ? <span className="text-xs text-[var(--z3-text-3)]">Crie grupos na aba Grupos.</span> : null}
            </div>
          </Field>
          {edit.id ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Ativo (desmarque para tirar o acesso)</label> : null}
          <ErrorNote error={save.error} />
          <div className="flex gap-2">
            <button className="z3-btn z3-btn-primary flex-1" disabled={!edit.displayName?.trim() || !edit.email?.trim() || save.isPending} onClick={() => save.mutate()} data-testid="button-save-student"><Plus size={15} /> {edit.id ? 'Salvar' : 'Cadastrar'}</button>
            {edit.id ? <button className="z3-btn" onClick={() => setEdit({ groupIds: [] })}>{edit.id ? 'Fechar' : 'Cancelar'}</button> : null}
          </div>
          {edit.id ? <StudentAccessBox key={edit.id} student={students.find((x) => x.id === edit.id) ?? (edit as Student)} /> : <p className="text-xs text-[var(--z3-text-3)]">Depois de cadastrar, crie aqui o usuário e a senha do aluno para ele já entrar no app.</p>}
        </div>
      </Card>
      <Card>
        <input className="z3-input mb-3" placeholder="Buscar aluno" value={query} onChange={(e) => setQuery(e.target.value)} />
        {shown.length === 0 ? <EmptyState icon={<Users size={20} />} title="Nenhum aluno cadastrado" /> : null}
        <ul className="divide-y divide-[var(--z3-border)]" data-testid="students-list">
          {shown.map((s) => (
            <li key={s.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className={`truncate text-sm font-bold ${s.active ? '' : 'text-[var(--z3-text-3)] line-through'}`}>{s.displayName}</p>
                <p className="truncate text-xs text-[var(--z3-text-3)]">{s.email} · {s.linked ? 'conta ativa' : 'ainda não entrou'}{s.groupIds.length ? ` · ${s.groupIds.map((g) => groups.find((x) => x.id === g)?.name).filter(Boolean).join(', ')}` : ''}</p>
              </div>
              <button className="z3-btn !min-h-8 !text-xs" onClick={() => setEdit({ ...s })} data-testid={`edit-student-${s.id}`}>{s.linked ? 'Editar' : 'Editar / criar acesso'}</button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

const DEFAULT_STUDENT_PASSWORD = '1234567890';
const appBase = import.meta.env.BASE_URL.replace(/\/$/, '');

/**
 * Acesso ao app (29/12/2026): a equipe cria o login do aluno (usuário = e-mail) com uma senha inicial
 * (padrão 1234567890, pode trocar) e copia os dados para mandar ao aluno. Se ele já tiver login, troca a senha.
 * A senha não fica salva no Zero3 PRO: aparece só agora, para copiar.
 */
function StudentAccessBox({ student }: { student: Student }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [password, setPassword] = useState(DEFAULT_STUDENT_PASSWORD);
  const [visible, setVisible] = useState(true);
  const [done, setDone] = useState<{ login: string; password: string; created: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const loginUrl = `${window.location.origin}${appBase}/${backend.kind === 'demo' ? 'demo/aluno/entrar' : 'aluno/entrar'}`;
  const create = useMutation({
    mutationFn: () => backend.createStudentAccess(student.id, { password }),
    onSuccess: (r) => {
      setDone({ login: r.login, password, created: r.created });
      setCopied(false);
      void qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'students'] });
    },
  });
  const message = done
    ? `Olá, ${student.displayName}! Seu acesso ao app Zero3 PRO:\nEntrar: ${loginUrl}\nUsuário: ${done.login}\nSenha: ${done.password}\nNo primeiro acesso, o app pede para você criar a sua própria senha (e confirmar o e-mail, se pedir).`
    : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="space-y-2 rounded-2xl border border-[var(--z3-border)] bg-[var(--z3-surface-2)] p-3" data-testid="student-access">
      <p className="flex items-center gap-2 text-sm font-extrabold"><KeyRound size={15} className="text-[var(--z3-purple)]" /> Acesso ao app</p>
      <p className="text-xs text-[var(--z3-text-2)]">{student.linked ? 'O aluno já tem login. Você pode definir uma senha nova e mandar de novo.' : 'Crie o login do aluno: o usuário é o e-mail e a senha já vem preenchida.'}</p>
      <Field label="Usuário (login)"><input className="z3-input" value={student.email} readOnly data-testid="student-access-login" /></Field>
      <Field label={student.linked ? 'Nova senha' : 'Senha inicial'} hint="Padrão 1234567890 (provisória: o aluno cria a própria senha no primeiro acesso). Mínimo de 8 caracteres.">
        <div className="flex gap-1.5">
          <input className="z3-input flex-1" type={visible ? 'text' : 'password'} value={password} maxLength={72} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" data-testid="student-access-password" />
          <button type="button" className="z3-btn !px-2.5" onClick={() => setVisible(!visible)} aria-label={visible ? 'Esconder senha' : 'Mostrar senha'}>{visible ? <EyeOff size={15} /> : <Eye size={15} />}</button>
        </div>
      </Field>
      <button className="z3-btn z3-btn-primary w-full" disabled={!student.active || password.length < 8 || create.isPending} onClick={() => create.mutate()} data-testid="button-create-access">
        <KeyRound size={15} /> {create.isPending ? 'Criando…' : student.linked ? 'Trocar senha' : 'Criar acesso'}
      </button>
      {!student.active ? <p className="text-xs text-amber-800">Ative o aluno para criar o acesso.</p> : null}
      <ErrorNote error={create.error} />
      {done ? (
        <div className="space-y-2 rounded-xl border border-[var(--z3-select)] bg-white p-2.5" data-testid="student-access-done">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--z3-select-ink)]"><Check size={14} /> {done.created ? 'Acesso criado.' : 'Senha atualizada.'} Copie e envie para o aluno:</p>
          <textarea className="z3-input min-h-[104px] w-full font-mono text-[11px]" readOnly value={message} onFocus={(e) => e.currentTarget.select()} data-testid="student-access-message" />
          <button type="button" className="z3-btn w-full" onClick={() => void copy()} data-testid="button-copy-access"><Copy size={15} /> {copied ? 'Copiado!' : 'Copiar usuário e senha'}</button>
          <p className="text-[11px] text-[var(--z3-text-3)]">A senha não fica salva no Zero3 PRO: guarde ou envie agora.</p>
        </div>
      ) : null}
    </div>
  );
}

function GroupsTab({ students, groups }: { students: Student[]; groups: StudentGroup[] }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<{ id?: string; name: string; active: boolean; studentIds: string[] }>({ name: '', active: true, studentIds: [] });
  const save = useMutation({
    mutationFn: () => backend.saveStudentGroup(edit),
    onSuccess: () => {
      setEdit({ name: '', active: true, studentIds: [] });
      qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'student-groups'] });
      qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'students'] });
    },
  });
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_minmax(0,1fr)] [&>*]:min-w-0">
      <Card data-testid="group-form">
        <p className="mb-3 text-sm font-extrabold">{edit.id ? 'Editar grupo' : 'Novo grupo'}</p>
        <div className="space-y-3">
          <Field label="Nome do grupo"><input className="z3-input" value={edit.name} maxLength={60} placeholder="Ex.: Iniciantes, RX, Turma 06:00" onChange={(e) => setEdit({ ...edit, name: e.target.value })} data-testid="group-name" /></Field>
          <Field label="Alunos do grupo">
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {students.filter((s) => s.active).map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={edit.studentIds.includes(s.id)} onChange={(e) => setEdit({ ...edit, studentIds: e.target.checked ? [...edit.studentIds, s.id] : edit.studentIds.filter((x) => x !== s.id) })} /> {s.displayName}
                </label>
              ))}
            </div>
          </Field>
          {edit.id ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Grupo ativo</label> : null}
          <ErrorNote error={save.error} />
          <div className="flex gap-2">
            <button className="z3-btn z3-btn-primary flex-1" disabled={!edit.name.trim() || save.isPending} onClick={() => save.mutate()} data-testid="button-save-group"><Plus size={15} /> {edit.id ? 'Salvar' : 'Criar grupo'}</button>
            {edit.id ? <button className="z3-btn" onClick={() => setEdit({ name: '', active: true, studentIds: [] })}>Cancelar</button> : null}
          </div>
        </div>
      </Card>
      <Card>
        {groups.length === 0 ? <EmptyState icon={<Users size={20} />} title="Nenhum grupo criado" /> : null}
        <ul className="divide-y divide-[var(--z3-border)]">
          {groups.map((g) => (
            <li key={g.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-bold ${g.active ? '' : 'text-[var(--z3-text-3)] line-through'}`}>{g.name}</p>
                <p className="truncate text-xs text-[var(--z3-text-3)]">{g.studentIds.length} aluno(s): {g.studentIds.map((id) => students.find((s) => s.id === id)?.displayName.split(' ')[0]).filter(Boolean).join(', ')}</p>
              </div>
              <button className="z3-btn !min-h-8 !text-xs" onClick={() => setEdit({ id: g.id, name: g.name, active: g.active, studentIds: g.studentIds })}>Editar</button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** Biblioteca de vídeos: salva "SNATCH" → link uma vez e reutiliza em qualquer treino. */
function VideosTab() {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const library = useQuery({ queryKey: ['timer', backend.kind, 'videos'], queryFn: () => backend.listVideos() });
  const [edit, setEdit] = useState<{ id?: string; title: string; url: string; active: boolean }>({ title: '', url: '', active: true });
  const [preview, setPreview] = useState<LibraryVideo | null>(null);
  const [query, setQuery] = useState('');
  const save = useMutation({
    mutationFn: () => backend.saveVideo({ ...edit, title: edit.title.trim().toUpperCase(), url: edit.url.trim() }),
    onSuccess: () => {
      setEdit({ title: '', url: '', active: true });
      qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'videos'] });
    },
  });
  const url = edit.url.trim();
  const urlHint = !url ? 'YouTube, Shorts ou Vimeo abrem dentro do app; outros links abrem no navegador.' : !/^https:\/\//i.test(url) ? 'Use um link que comece com https://' : videoEmbedUrl(url) ? 'Link reconhecido: abre dentro do app.' : 'Este link abre no navegador do aluno.';
  const shown = (library.data ?? []).filter((v) => v.title.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_minmax(0,1fr)] [&>*]:min-w-0">
      <Card data-testid="video-form">
        <p className="mb-3 text-sm font-extrabold">{edit.id ? 'Editar vídeo' : 'Novo vídeo na biblioteca'}</p>
        <div className="space-y-3">
          <Field label="Título (nome do movimento)"><input className="z3-input uppercase" value={edit.title} maxLength={60} placeholder="Ex.: SNATCH" onChange={(e) => setEdit({ ...edit, title: e.target.value })} data-testid="video-title" /></Field>
          <Field label="Link do vídeo" hint={urlHint}><input type="url" className="z3-input" value={edit.url} maxLength={500} placeholder="https://www.youtube.com/watch?v=…" onChange={(e) => setEdit({ ...edit, url: e.target.value })} data-testid="video-url" /></Field>
          {edit.id ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Disponível para anexar</label> : null}
          <ErrorNote error={save.error} />
          <div className="flex gap-2">
            <button className="z3-btn z3-btn-primary flex-1" disabled={!edit.title.trim() || !/^https:\/\//i.test(url) || save.isPending} onClick={() => save.mutate()} data-testid="button-save-video"><Plus size={15} /> {edit.id ? 'Salvar' : 'Salvar na biblioteca'}</button>
            {edit.id ? <button className="z3-btn" onClick={() => setEdit({ title: '', url: '', active: true })}>Cancelar</button> : null}
          </div>
        </div>
      </Card>
      <Card>
        <input className="z3-input mb-3" placeholder="Buscar vídeo" value={query} onChange={(e) => setQuery(e.target.value)} />
        <ErrorNote error={library.error} />
        {shown.length === 0 && !library.isLoading ? <EmptyState icon={<Video size={20} />} title="Nenhum vídeo na biblioteca" /> : null}
        <ul className="divide-y divide-[var(--z3-border)]" data-testid="videos-list">
          {shown.map((v) => (
            <li key={v.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <div className={v.active ? '' : 'opacity-50'}><VideoLink video={v} onOpen={() => setPreview(v)} /></div>
                <p className="mt-0.5 truncate text-[11px] text-[var(--z3-text-3)]">{v.url}{v.active ? '' : ' · indisponível'}</p>
              </div>
              <button className="z3-btn !min-h-8 !text-xs" onClick={() => setEdit({ id: v.id, title: v.title, url: v.url, active: v.active })}>Editar</button>
            </li>
          ))}
        </ul>
      </Card>
      {preview ? <VideoOverlay video={preview} onClose={() => setPreview(null)} /> : null}
    </div>
  );
}
