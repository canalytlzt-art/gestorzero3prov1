import { Suspense, lazy, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Megaphone, Pause, Pencil, Play, Plus, Save, Send, Trash2 } from 'lucide-react';
import {
  NOTICE_ANIMATIONS,
  NOTICE_ANIMATION_LABELS,
  NOTICE_PRESENTATIONS,
  NOTICE_PRESENTATION_LABELS,
  type Notice,
  intervalToPerHour,
  noticeDistribution,
  noticeIntervalMs,
  noticeSchema,
  normalizeNotices,
  perHourToIntervalMin,
  validateNotice,
  zonedParts,
} from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { useRoom } from '../live/use-room';
import { TvStage } from '../components/tv-stage';
import { NoticeOverlay } from '../components/notice-overlay';
// V1.6: painel de campanhas só para quem administra a TV (fora do bundle do Coach).
// Avisos com avatares (Gabriel/Guilherme): só Gestor; o backend valida de novo.
const AvatarNoticesPanel = lazy(() => import('../components/avatar-notices-panel').then((m) => ({ default: m.AvatarNoticesPanel })));
const CampaignsPanel = lazy(() => import('../components/campaigns-panel').then((m) => ({ default: m.CampaignsPanel })));
import { SegmentedControl } from '../components/ds';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field, PageHeader } from '../components/ui';

const INTERVAL_PRESETS = [10, 15, 20, 30];
const PER_HOUR_PRESETS = [2, 3, 4];
const DURATION_PRESETS = [5, 10, 15];

function statusOf(n: Notice, nowMs: number): { label: string; cls: string } {
  const today = zonedParts(nowMs).date;
  if (!n.active) return { label: 'Pausado', cls: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)]' };
  if (n.endDate && n.endDate < today) return { label: 'Encerrado', cls: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)]' };
  if (n.startDate && n.startDate > today) return { label: 'Agendado', cls: 'bg-amber-100 text-amber-900' };
  return { label: 'Ativo', cls: 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]' };
}

const fmtTime = (ms: number) => zonedParts(ms).time;

/** Linha do tempo da próxima hora (prévia da distribuição). */
function DistributionPreview({ notice }: { notice: Notice }) {
  const now = Date.now();
  const starts = noticeDistribution(notice, now);
  return (
    <div data-testid="notice-distribution">
      <div className="relative h-8 rounded-lg bg-[var(--z3-surface-2)]">
        {starts.map((t) => (
          <span key={t} className="absolute top-1 h-6 rounded bg-[var(--z3-purple)]" style={{ left: `${((t - now) / 3_600_000) * 100}%`, width: `${Math.max(0.6, ((notice.durationSec * 1000) / 3_600_000) * 100)}%` }} title={fmtTime(t)} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-[var(--z3-text-3)]"><span>agora · {fmtTime(now)}</span><span>+30 min</span><span>+60 min</span></div>
      <p className="mt-1 text-xs text-[var(--z3-text-2)]">
        {starts.length} exibição(ões) na próxima hora ({starts.map(fmtTime).join(', ') || 'nenhuma — fora do período/janela'}), {notice.durationSec}s cada · intervalo planejado de {Math.round(noticeIntervalMs(notice) / 60000)} min.
      </p>
    </div>
  );
}

function NoticeForm({ initial, rooms, onSave, onCancel, saving }: { initial: Notice; rooms: Array<{ id: string; name: string }>; onSave: (n: Notice) => void; onCancel: () => void; saving: boolean }) {
  const [n, setN] = useState<Notice>(initial);
  const set = (patch: Partial<Notice>) => setN({ ...n, ...patch });
  const errors = validateNotice(n);
  const [customDuration, setCustomDuration] = useState(!DURATION_PRESETS.includes(n.durationSec));
  return (
    <Card className="space-y-4" data-testid="notice-form">
      <div className="grid gap-3 sm:grid-cols-[1fr_1.6fr]">
        <Field label="Título"><input className="z3-input" maxLength={80} value={n.title} onChange={(e) => set({ title: e.target.value })} data-testid="notice-title" /></Field>
        <Field label="Mensagem"><textarea className="z3-input min-h-[64px]" maxLength={400} value={n.message} onChange={(e) => set({ message: e.target.value })} data-testid="notice-message" /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Data de início"><input type="date" className="z3-input" value={n.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value || null })} /></Field>
        <Field label="Data de encerramento"><input type="date" className="z3-input" value={n.endDate ?? ''} onChange={(e) => set({ endDate: e.target.value || null })} /></Field>
        <Field label="Exibir das (Brasília)"><input type="time" className="z3-input" value={n.startTime ?? ''} onChange={(e) => set({ startTime: e.target.value || null })} /></Field>
        <Field label="Até"><input type="time" className="z3-input" value={n.endTime ?? ''} onChange={(e) => set({ endTime: e.target.value || null })} /></Field>
      </div>
      <div>
        <p className="mb-1 text-sm font-semibold text-[var(--z3-text-2)]">Salas</p>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="z3-chip" aria-pressed={n.rooms.length === 0} onClick={() => set({ rooms: [] })}>Todas as salas</button>
          {rooms.map((r) => <button key={r.id} type="button" className="z3-chip" aria-pressed={n.rooms.includes(r.id)} onClick={() => set({ rooms: n.rooms.includes(r.id) ? n.rooms.filter((x) => x !== r.id) : [...n.rooms, r.id] })}>{r.name}</button>)}
        </div>
      </div>
      <div className="space-y-2 rounded-2xl border border-[var(--z3-border)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold">Frequência</p>
          <SegmentedControl value={n.mode} onChange={(mode) => set(mode === 'frequency' ? { mode, perHour: Math.max(1, Math.round(intervalToPerHour(n.intervalMin))) } : { mode, intervalMin: Math.max(1, Math.round(perHourToIntervalMin(n.perHour))) })} label="Modo de programação" options={[{ value: 'interval', label: 'Por intervalo' }, { value: 'frequency', label: 'Por frequência' }]} />
        </div>
        {n.mode === 'interval' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {INTERVAL_PRESETS.map((m) => <button key={m} type="button" className="z3-btn z3-btn-ghost z3-btn-select !min-h-9" aria-pressed={n.intervalMin === m} onClick={() => set({ intervalMin: m })} data-testid={`notice-interval-${m}`}>A cada {m} min</button>)}
            <label className="flex items-center gap-1 text-sm">Personalizado <input type="number" min={1} max={240} className="z3-input !min-h-9 w-20" value={n.intervalMin} onChange={(e) => set({ intervalMin: Math.max(1, Number(e.target.value) || 1) })} /> min</label>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {PER_HOUR_PRESETS.map((x) => <button key={x} type="button" className="z3-btn z3-btn-ghost z3-btn-select !min-h-9" aria-pressed={n.perHour === x} onClick={() => set({ perHour: x })} data-testid={`notice-perhour-${x}`}>{x} vezes por hora</button>)}
            <label className="flex items-center gap-1 text-sm">Personalizado <input type="number" min={1} max={60} className="z3-input !min-h-9 w-20" value={n.perHour} onChange={(e) => set({ perHour: Math.max(1, Number(e.target.value) || 1) })} /> ×/h</label>
          </div>
        )}
        <p className="text-xs text-[var(--z3-text-3)]" data-testid="notice-equivalence">
          Equivale a {n.mode === 'interval' ? `${intervalToPerHour(n.intervalMin)} exibição(ões) por hora` : `um intervalo planejado de ${perHourToIntervalMin(n.perHour)} min`}. Apenas um modo é usado por aviso (sem agendamentos conflitantes).
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-semibold">Duração da apresentação:</span>
          {DURATION_PRESETS.map((d) => <button key={d} type="button" className="z3-btn z3-btn-ghost z3-btn-select !min-h-9" aria-pressed={!customDuration && n.durationSec === d} onClick={() => { setCustomDuration(false); set({ durationSec: d }); }} data-testid={`notice-duration-${d}`}>{d} s</button>)}
          <button type="button" className="z3-btn z3-btn-ghost z3-btn-select !min-h-9" aria-pressed={customDuration} onClick={() => setCustomDuration(true)}>Personalizado</button>
          {customDuration ? <input type="number" min={3} max={120} className="z3-input !min-h-9 w-20" value={n.durationSec} onChange={(e) => set({ durationSec: Math.min(120, Math.max(3, Number(e.target.value) || 3)) })} data-testid="notice-duration-custom" /> : null}
        </div>
        <DistributionPreview notice={n} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Apresentação">
          <select className="z3-input" value={n.presentation} onChange={(e) => set({ presentation: e.target.value as Notice['presentation'] })} data-testid="notice-presentation">{NOTICE_PRESENTATIONS.map((p) => <option key={p} value={p}>{NOTICE_PRESENTATION_LABELS[p]}</option>)}</select>
        </Field>
        <Field label="Animação">
          <select className="z3-input" value={n.animation} onChange={(e) => set({ animation: e.target.value as Notice['animation'] })}>{NOTICE_ANIMATIONS.map((a) => <option key={a} value={a}>{NOTICE_ANIMATION_LABELS[a]}</option>)}</select>
        </Field>
        <Field label="Prioridade">
          <select className="z3-input" value={n.priority} onChange={(e) => set({ priority: Number(e.target.value) })}><option value={1}>Baixa</option><option value={2}>Normal</option><option value={3}>Alta</option></select>
        </Field>
      </div>
      <p className="text-xs text-[var(--z3-text-3)]">Durante uma atividade, telas cheias e modais viram faixa inferior para manter o cronômetro visível. Em preparação, largada, últimos segundos e transições, o aviso é adiado.</p>
      <div className="overflow-hidden rounded-[16px]">
        <TvStage roomName="Prévia" room={null} pos={null} nowMs={Date.now()} preview idle={{ title: 'Prévia do aviso', subtitle: 'Tela de espera', content: null }} overlay={<NoticeOverlay preview active={{ notice: n, presentation: n.presentation, key: 'preview', until: Infinity }} />} />
      </div>
      {errors.length ? <ErrorNote error={new Error(errors.join(' '))} /> : null}
      <div className="flex flex-wrap gap-2">
        <button className="z3-btn z3-btn-primary" disabled={!!errors.length || saving} onClick={() => onSave(n)} data-testid="notice-save"><Save size={15} /> Salvar aviso</button>
        <button className="z3-btn z3-btn-ghost" onClick={onCancel}>Cancelar</button>
      </div>
    </Card>
  );
}

export function NoticesPage() {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const me = useTimerMe();
  const canManage = useCan('settings.manage');
  const settings = useQuery({ queryKey: timerKeys.settings(backend.kind), queryFn: () => backend.getSettings() });
  const roomId = me.data?.rooms[0]?.id ?? null;
  const { send } = useRoom(canManage ? roomId : null);
  const notices = useMemo(() => normalizeNotices(settings.data?.announcements), [settings.data?.announcements]);
  const [editing, setEditing] = useState<Notice | null>(null);
  const [institutional, setInstitutional] = useState<string | null>(null);
  const persist = useMutation({
    mutationFn: (list: Notice[]) => backend.putSetting('announcements', list),
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: timerKeys.settings(backend.kind) });
    },
  });
  const saveInstitutional = useMutation({ mutationFn: () => backend.putSetting('institutional', { message: institutional ?? '' }), onSuccess: () => qc.invalidateQueries({ queryKey: timerKeys.settings(backend.kind) }) });
  const upsert = (n: Notice) => persist.mutate(notices.some((x) => x.id === n.id) ? notices.map((x) => (x.id === n.id ? n : x)) : [...notices, n]);
  const now = Date.now();

  if (!canManage) return <EmptyState icon={<Megaphone size={20} />} title="Acesso restrito">Somente administradores configuram avisos institucionais.</EmptyState>;
  return (
    <div>
      <PageHeader
        eyebrow="configurações · TV"
        title="Avisos institucionais e TV"
        actions={<button className="z3-btn z3-btn-primary" onClick={() => setEditing(noticeSchema.parse({ id: crypto.randomUUID(), title: '', message: '' }))} data-testid="button-new-notice"><Plus size={15} /> Novo aviso</button>}
      >
        Comunicados temporários na TV (eventos, feriados, workshops, competições, campanhas). Não pausam nem alteram o cronômetro.
      </PageHeader>
      <ErrorNote error={settings.error ?? persist.error} />
      {editing ? <NoticeForm key={editing.id} initial={editing} rooms={me.data?.rooms ?? []} onSave={upsert} onCancel={() => setEditing(null)} saving={persist.isPending} /> : null}
      <div className="mt-4 space-y-2" data-testid="notice-list">
        {notices.length === 0 ? <EmptyState icon={<BellRing size={20} />} title="Nenhum aviso">Crie um aviso para exibir na TV.</EmptyState> : null}
        {notices.map((n) => {
          const st = statusOf(n, now);
          return (
            <Card key={n.id} className="flex flex-wrap items-center gap-3 !py-3" data-testid="notice-item">
              <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${st.cls}`}>{st.label}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{n.title || n.message.slice(0, 60)}</p>
                <p className="truncate text-xs text-[var(--z3-text-3)]">{n.mode === 'frequency' ? `${n.perHour}×/hora` : `a cada ${n.intervalMin} min`} · {n.durationSec}s · {NOTICE_PRESENTATION_LABELS[n.presentation]} · {NOTICE_ANIMATION_LABELS[n.animation]} · prioridade {['', 'baixa', 'normal', 'alta'][n.priority]}{n.startDate || n.endDate ? ` · ${n.startDate ?? '…'} → ${n.endDate ?? '…'}` : ''}{n.startTime ? ` · ${n.startTime}–${n.endTime}` : ''}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => setEditing(n)} data-testid="notice-edit"><Pencil size={14} /> Editar</button>
                <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => upsert({ ...n, active: !n.active })} data-testid="notice-toggle">{n.active ? <><Pause size={14} /> Pausar</> : <><Play size={14} /> Reativar</>}</button>
                <button className="z3-btn z3-btn-ghost !min-h-9" disabled={!roomId} onClick={() => void send({ type: 'oneShot', kind: 'notice', noticeId: n.id }, { label: 'Exibir aviso na TV' })} data-testid="notice-test"><Send size={14} /> Exibir agora na TV</button>
                <ConfirmButton className="z3-btn z3-btn-ghost !min-h-9" confirmLabel="Excluir aviso" onConfirm={() => persist.mutate(notices.filter((x) => x.id !== n.id))}><Trash2 size={14} /></ConfirmButton>
              </div>
            </Card>
          );
        })}
      </div>
      {canManage ? <Suspense fallback={null}><AvatarNoticesPanel rooms={me.data?.rooms ?? []} /></Suspense> : null}
      <Suspense fallback={null}><CampaignsPanel rooms={me.data?.rooms ?? []} /></Suspense>
      <Card className="mt-4 space-y-2">
        <p className="font-bold">Mensagem institucional (tela de espera)</p>
        <input className="z3-input" maxLength={160} value={institutional ?? settings.data?.institutional?.message ?? ''} onChange={(e) => setInstitutional(e.target.value)} />
        <button className="z3-btn z3-btn-dark" disabled={institutional === null || saveInstitutional.isPending} onClick={() => saveInstitutional.mutate()}><Save size={14} /> Salvar mensagem</button>
      </Card>
    </div>
  );
}
