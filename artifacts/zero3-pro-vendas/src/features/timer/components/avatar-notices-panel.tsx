import { Suspense, lazy, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, ListChecks, Pause, Pencil, Play, Plus, Send, Square, Users } from 'lucide-react';
import {
  type AvatarNotice,
  type AvatarNoticeInput,
  type AvatarWindow,
  type CastMember,
  type CastMode,
  type DuoPreset,
  AVATAR_LABELS,
  AVATAR_LOG_LABELS,
  AVATAR_NOTICE_TYPES,
  AVATAR_NOTICE_TYPE_LABELS,
  AVATAR_STATUS_LABELS,
  AVATAR_WINDOWS,
  AVATAR_WINDOW_LABELS,
  CAST_MODE_LABELS,
  DUO_PRESETS,
  DUO_PRESET_LABELS,
  GESTURES,
  GESTURE_LABELS,
  NOTICE_TEXT_MAX,
  OUTFITS,
  OUTFIT_LABELS,
  POSES,
  POSE_LABELS,
  avatarNoticeInputSchema,
  defaultCast,
  duoPreset,
  resolveFrame,
  zonedParts,
} from '@workspace/timer-engine';
import { useTimer } from '../context';
import type { AvatarNoticeView } from '../backend/types';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field } from './ui';
import { SegmentedControl } from './ds';

const AvatarOverlay = lazy(() => import('./avatar-overlay'));
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

type Draft = Required<Pick<AvatarNoticeInput, 'title' | 'text' | 'startDate' | 'time'>> & {
  type: (typeof AVATAR_NOTICE_TYPES)[number];
  priority: number;
  repeat: 'none' | 'weekly';
  weekdays: number[];
  endDate: string | null;
  durationSec: number;
  windows: AvatarWindow[];
  rooms: string[];
  devices: string[];
  castMode: CastMode;
  cast: CastMember[];
};

function emptyDraft(): Draft {
  const now = zonedParts(Date.now());
  return { title: '', text: '', type: 'aviso', priority: 2, startDate: now.date, time: now.time.slice(0, 5), repeat: 'none', weekdays: [], endDate: null, durationSec: 6, windows: ['free'], rooms: [], devices: [], castMode: 'gabriel', cast: defaultCast('gabriel') };
}
const fromNotice = (n: AvatarNotice): Draft => ({ title: n.title, text: n.text, type: n.type, priority: n.priority, startDate: n.startDate, time: n.time, repeat: n.repeat, weekdays: n.weekdays, endDate: n.endDate, durationSec: n.durationSec, windows: n.windows, rooms: n.rooms, devices: n.devices, castMode: n.castMode, cast: n.cast });

const STATUS_CLS: Record<string, string> = {
  draft: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-2)]',
  scheduled: 'bg-amber-100 text-amber-900',
  active: 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]',
  paused: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)]',
  ended: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)] line-through',
};

function CastEditor({ d, set }: { d: Draft; set: (p: Partial<Draft>) => void }) {
  const setMode = (castMode: CastMode) => set({ castMode, cast: defaultCast(castMode) });
  const patch = (i: number, p: Partial<CastMember>) => {
    const cast = d.cast.map((c, j) => (j === i ? { ...c, ...p } : c));
    // Slots nunca colidem na dupla: trocar um lado empurra o outro.
    if (p.slot && cast.length === 2) cast[1 - i] = { ...cast[1 - i], slot: p.slot === 'left' ? 'right' : 'left' };
    set({ cast });
  };
  return (
    <div className="space-y-3" data-testid="avatar-cast-editor">
      <SegmentedControl value={d.castMode} onChange={setMode} label="Quem aparece" options={(['gabriel', 'guilherme', 'duo'] as const).map((m) => ({ value: m, label: CAST_MODE_LABELS[m] }))} />
      {d.castMode === 'duo' ? (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Cena da dupla">
          {DUO_PRESETS.map((p: DuoPreset) => (
            <button key={p} type="button" className="z3-chip" onClick={() => set({ cast: duoPreset(p) })} data-testid={`avatar-preset-${p}`}>{DUO_PRESET_LABELS[p]}</button>
          ))}
        </div>
      ) : null}
      {d.cast.map((c, i) => {
        const r = resolveFrame(c.avatarId, c.outfit, c.pose, c.gestureId);
        return (
          <div key={c.avatarId} className="rounded-xl border border-[var(--z3-border)] p-3" data-testid={`avatar-cast-${c.avatarId}`}>
            <p className="text-sm font-bold">{AVATAR_LABELS[c.avatarId]}</p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Field label="Roupa"><select className="z3-input" value={c.outfit} onChange={(e) => patch(i, { outfit: e.target.value as CastMember['outfit'] })}>{OUTFITS.map((o) => <option key={o} value={o}>{OUTFIT_LABELS[o]}</option>)}</select></Field>
              <Field label="Pose"><select className="z3-input" value={c.pose} onChange={(e) => patch(i, { pose: e.target.value as CastMember['pose'] })}>{POSES.map((o) => <option key={o} value={o}>{POSE_LABELS[o]}</option>)}</select></Field>
              <Field label="Gesto"><select className="z3-input" value={c.gestureId} onChange={(e) => patch(i, { gestureId: e.target.value as CastMember['gestureId'] })}>{GESTURES.map((o) => <option key={o} value={o}>{GESTURE_LABELS[o]}</option>)}</select></Field>
              <Field label="Lado"><select className="z3-input" value={c.slot} onChange={(e) => patch(i, { slot: e.target.value as CastMember['slot'] })}><option value="left">Esquerda</option><option value="right">Direita</option></select></Field>
            </div>
            {r.reason ? <p className="mt-1 text-xs text-amber-800" data-testid="avatar-fallback-note">{r.reason}</p> : null}
          </div>
        );
      })}
    </div>
  );
}

function Preview({ d }: { d: Draft }) {
  // Prévia local: não cria ocorrência nem registro.
  const [run, setRun] = useState(0);
  return (
    <div className="space-y-2">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-[var(--z3-graphite)]" data-testid="avatar-preview">
        <div className="absolute right-[4%] top-[18%] text-right text-white/80">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--z3-cyan)]">Cronômetro</p>
          <p className="z3-digits text-4xl font-extrabold tabular-nums">12:00</p>
        </div>
        <Suspense fallback={null}>
          <AvatarOverlay key={run} preview durationMs={Infinity} notice={{ id: 'preview', title: d.title || 'Título do aviso', text: d.text || 'Texto curto do aviso na TV.', type: d.type, priority: d.priority, cast: d.cast, castMode: d.castMode }} />
        </Suspense>
      </div>
      <button type="button" className="z3-btn z3-btn-ghost !min-h-9" onClick={() => setRun((x) => x + 1)} data-testid="avatar-preview-replay"><Eye size={14} /> Rever animação</button>
      <p className="text-xs text-[var(--z3-text-3)]">Prévia sem envio: não cria exibição nem registro. Na TV de 1080p a escala é a mesma.</p>
    </div>
  );
}

function NoticeForm({ initial, editing, rooms, devices, onClose }: { initial: Draft; editing: AvatarNotice | null; rooms: Array<{ id: string; name: string }>; devices: Array<{ id: string; roomId: string; name: string }>; onClose: () => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>(initial);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const parsed = avatarNoticeInputSchema.safeParse(d);
  const save = useMutation({
    mutationFn: (status: 'draft' | 'scheduled') =>
      editing
        ? backend.updateAvatarNotice(editing.id, editing.revision, d).then(async (n) => (status === 'scheduled' && n.status !== 'scheduled' ? backend.setAvatarNoticeStatus(n.id, 'scheduled') : n))
        : backend.createAvatarNotice({ ...d, status }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'avatar-notices'] });
      onClose();
    },
  });
  const toggle = <T,>(arr: T[], v: T, on: boolean) => (on ? [...new Set([...arr, v])] : arr.filter((x) => x !== v));
  const visibleDevices = devices.filter((dv) => !d.rooms.length || d.rooms.includes(dv.roomId));
  return (
    <Card className="mt-3 grid gap-4 xl:grid-cols-[1fr_440px]" data-testid="avatar-notice-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Título"><input className="z3-input" maxLength={60} value={d.title} onChange={(e) => set({ title: e.target.value })} data-testid="avatar-title" /></Field>
        <Field label="Tipo e prioridade">
          <div className="flex gap-2">
            <select className="z3-input" value={d.type} onChange={(e) => set({ type: e.target.value as Draft['type'] })} data-testid="avatar-type">{AVATAR_NOTICE_TYPES.map((t) => <option key={t} value={t}>{AVATAR_NOTICE_TYPE_LABELS[t]}</option>)}</select>
            <select className="z3-input" value={d.priority} onChange={(e) => set({ priority: Number(e.target.value) })} data-testid="avatar-priority"><option value={1}>Baixa</option><option value={2}>Normal</option><option value={3}>Alta</option></select>
          </div>
        </Field>
        <div className="sm:col-span-2">
          <Field label={`Texto na TV (${d.text.length}/${NOTICE_TEXT_MAX})`} hint="Texto curto, exibido como texto simples.">
            <input className="z3-input" maxLength={NOTICE_TEXT_MAX} value={d.text} onChange={(e) => set({ text: e.target.value })} data-testid="avatar-text-input" />
          </Field>
        </div>
        <Field label="Data de início (Brasília)"><input type="date" className="z3-input" value={d.startDate} onChange={(e) => set({ startDate: e.target.value })} data-testid="avatar-date" /></Field>
        <Field label="Horário"><input type="time" className="z3-input" value={d.time} onChange={(e) => set({ time: e.target.value })} data-testid="avatar-time" /></Field>
        <Field label="Repetição">
          <SegmentedControl value={d.repeat} onChange={(v) => set({ repeat: v, weekdays: v === 'weekly' && !d.weekdays.length ? [new Date(`${d.startDate}T12:00:00Z`).getUTCDay()] : d.weekdays })} label="Repetição" options={[{ value: 'none', label: 'Uma vez' }, { value: 'weekly', label: 'Semanal' }]} />
        </Field>
        {d.repeat === 'weekly' ? (
          <Field label="Dias e data final">
            <div className="flex flex-wrap gap-2 text-sm">
              {WEEKDAYS.map((w, i) => <label key={w} className="flex items-center gap-1"><input type="checkbox" checked={d.weekdays.includes(i)} onChange={(e) => set({ weekdays: toggle(d.weekdays, i, e.target.checked) })} /> {w}</label>)}
            </div>
            <input type="date" className="z3-input mt-1" value={d.endDate ?? ''} onChange={(e) => set({ endDate: e.target.value || null })} data-testid="avatar-end-date" />
          </Field>
        ) : <div />}
        <Field label={`Duração na tela: ${d.durationSec}s`} hint="Entre 3 e 15 segundos.">
          <input type="range" min={3} max={15} value={d.durationSec} onChange={(e) => set({ durationSec: Number(e.target.value) })} data-testid="avatar-duration" />
        </Field>
        <Field label="Quando pode aparecer" hint="Pela fase da aula na sala. Avisos comuns esperam os últimos 10 s de contagem; prioridade alta não espera.">
          <div className="flex flex-wrap gap-3 text-sm">
            {AVATAR_WINDOWS.map((w) => <label key={w} className="flex items-center gap-1.5"><input type="checkbox" checked={d.windows.includes(w)} onChange={(e) => set({ windows: toggle(d.windows, w, e.target.checked) })} data-testid={`avatar-window-${w}`} /> {AVATAR_WINDOW_LABELS[w]}</label>)}
          </div>
        </Field>
        <Field label="Salas" hint="Nenhuma marcada = todas.">
          <div className="flex flex-wrap gap-3 text-sm">
            {rooms.map((r) => <label key={r.id} className="flex items-center gap-1.5"><input type="checkbox" checked={d.rooms.includes(r.id)} onChange={(e) => set({ rooms: toggle(d.rooms, r.id, e.target.checked) })} /> {r.name}</label>)}
          </div>
        </Field>
        <Field label="TVs" hint="Nenhuma marcada = todas as TVs das salas.">
          <div className="flex flex-wrap gap-3 text-sm">
            {visibleDevices.length ? visibleDevices.map((dv) => <label key={dv.id} className="flex items-center gap-1.5"><input type="checkbox" checked={d.devices.includes(dv.id)} onChange={(e) => set({ devices: toggle(d.devices, dv.id, e.target.checked) })} /> {dv.name}</label>) : <span className="text-[var(--z3-text-3)]">Nenhuma TV pareada.</span>}
          </div>
        </Field>
        <div className="sm:col-span-2"><Field label="Quem aparece"><CastEditor d={d} set={set} /></Field></div>
      </div>
      <div className="space-y-3">
        <Preview d={d} />
        {!parsed.success ? <p className="text-xs text-amber-800" data-testid="avatar-invalid">{parsed.error.issues[0]?.message}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button className="z3-btn z3-btn-primary" disabled={!parsed.success || save.isPending} onClick={() => save.mutate('scheduled')} data-testid="avatar-schedule">Programar</button>
          <button className="z3-btn z3-btn-dark" disabled={!parsed.success || save.isPending} onClick={() => save.mutate('draft')} data-testid="avatar-save-draft">{editing ? 'Salvar' : 'Salvar rascunho'}</button>
          <button className="z3-btn z3-btn-ghost" onClick={onClose}>Fechar</button>
        </div>
        <ErrorNote error={save.error} />
      </div>
    </Card>
  );
}

function SendNow({ n, rooms, devices, onDone }: { n: AvatarNotice; rooms: Array<{ id: string; name: string }>; devices: Array<{ id: string; roomId: string; name: string }>; onDone: () => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [roomSel, setRoomSel] = useState<string[]>(n.rooms.length ? n.rooms : []);
  const [devSel, setDevSel] = useState<string[]>(n.devices);
  const send = useMutation({
    mutationFn: () => backend.sendAvatarNotice(n.id, { rooms: roomSel, devices: devSel }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'avatar-notices'] }); onDone(); },
  });
  const names = (ids: string[], list: Array<{ id: string; name: string }>) => ids.map((id) => list.find((x) => x.id === id)?.name ?? id).join(', ');
  return (
    <div className="mt-2 w-full rounded-xl border border-[var(--z3-border-strong)] bg-[var(--z3-surface-2)] p-3" data-testid="avatar-send-confirm">
      <p className="text-sm font-bold">Enviar agora para a TV</p>
      <div className="mt-2 flex flex-wrap gap-3 text-sm">
        {rooms.map((r) => <label key={r.id} className="flex items-center gap-1.5"><input type="checkbox" checked={roomSel.includes(r.id)} onChange={(e) => setRoomSel(e.target.checked ? [...roomSel, r.id] : roomSel.filter((x) => x !== r.id))} data-testid={`avatar-send-room-${r.id}`} /> {r.name}</label>)}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-sm">
        {devices.filter((dv) => roomSel.includes(dv.roomId)).map((dv) => <label key={dv.id} className="flex items-center gap-1.5"><input type="checkbox" checked={devSel.includes(dv.id)} onChange={(e) => setDevSel(e.target.checked ? [...devSel, dv.id] : devSel.filter((x) => x !== dv.id))} /> {dv.name}</label>)}
      </div>
      <p className="mt-2 text-xs text-[var(--z3-text-2)]" data-testid="avatar-send-summary">
        {roomSel.length ? <>Sala(s): <b>{names(roomSel, rooms)}</b> · TV(s): <b>{devSel.length ? names(devSel, devices) : 'todas da sala'}</b>. Respeita a janela escolhida e a contagem crítica; vale por 5 min.</> : 'Escolha a sala para confirmar.'}
      </p>
      <div className="mt-2 flex gap-2">
        <button className="z3-btn z3-btn-primary !min-h-9" disabled={!roomSel.length || send.isPending} onClick={() => send.mutate()} data-testid="avatar-send-confirm-button"><Send size={14} /> Confirmar envio</button>
        <button className="z3-btn z3-btn-ghost !min-h-9" onClick={onDone}>Cancelar</button>
      </div>
      <ErrorNote error={send.error} />
    </div>
  );
}

function NoticeLog({ id }: { id: string }) {
  const { backend } = useTimer();
  const log = useQuery({ queryKey: ['timer', backend.kind, 'avatar-notices', 'log', id], queryFn: () => backend.avatarNoticeLog(id), refetchInterval: 10_000 });
  const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return (
    <ul className="mt-2 w-full space-y-1 text-xs" data-testid="avatar-log">
      {(log.data ?? []).map((l) => (
        <li key={l.id} className="rounded bg-[var(--z3-surface-2)] px-2 py-1">
          {fmt(l.createdAt)} · <b>{AVATAR_LOG_LABELS[l.event]}</b> · {l.actorKind === 'device' ? `TV ${l.deviceId ?? ''}` : l.actorName ?? 'Sistema'}{l.detail ? ` · ${l.detail}` : ''}
        </li>
      ))}
      {log.data?.length === 0 ? <li className="text-[var(--z3-text-3)]">Sem registros.</li> : null}
    </ul>
  );
}

/** Administração → Avisos da TV: avisos, lembretes e ações coletivas com Gabriel e/ou Guilherme. */
export function AvatarNoticesPanel({ rooms }: { rooms: Array<{ id: string; name: string }> }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const key = ['timer', backend.kind, 'avatar-notices'];
  const list = useQuery({ queryKey: key, queryFn: () => backend.listAvatarNotices(), refetchInterval: 30_000 });
  const devicesQ = useQuery({ queryKey: ['timer', backend.kind, 'devices'], queryFn: () => backend.listDevices(), retry: false });
  const devices = (devicesQ.data ?? []).filter((dv) => !dv.revokedAt);
  const [form, setForm] = useState<{ draft: Draft; editing: AvatarNotice | null } | null>(null);
  const [open, setOpen] = useState<{ id: string; what: 'log' | 'send' } | null>(null);
  const done = () => qc.invalidateQueries({ queryKey: key });
  const flag = useMutation({ mutationFn: (enabled: boolean) => backend.setAvatarNoticesEnabled(enabled), onSuccess: done });
  const status = useMutation({ mutationFn: ({ id, s }: { id: string; s: 'scheduled' | 'paused' | 'ended' }) => backend.setAvatarNoticeStatus(id, s), onSuccess: done });
  const dup = useMutation({ mutationFn: (id: string) => backend.duplicateAvatarNotice(id), onSuccess: (c) => { void done(); setForm({ draft: fromNotice(c), editing: c }); } });
  const enabled = list.data?.enabled ?? false;
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? id;
  const items: AvatarNoticeView[] = list.data?.notices ?? [];
  return (
    <section className="mt-6" data-testid="avatar-notices-panel">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold">Avisos da TV com Gabriel e Guilherme</h2>
          <p className="text-sm text-[var(--z3-text-3)]">Avisos curtos com avatar na faixa inferior. O cronômetro continua visível e contando; nada aqui mexe na aula.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-md px-2 py-1 text-xs font-bold ${enabled ? 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]' : 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)]'}`} data-testid="avatar-flag-state">{enabled ? 'Ligado nas TVs' : 'Desligado nas TVs'}</span>
          <ConfirmButton className="z3-btn z3-btn-ghost !min-h-9" confirmLabel={enabled ? 'Desligar em todas as TVs' : 'Ligar nas TVs'} onConfirm={() => flag.mutate(!enabled)} testId="avatar-flag-toggle">{enabled ? 'Desligar' : 'Ligar'}</ConfirmButton>
          <button className="z3-btn z3-btn-primary" onClick={() => setForm({ draft: emptyDraft(), editing: null })} data-testid="button-new-avatar-notice"><Plus size={15} /> Novo aviso</button>
        </div>
      </div>
      {form ? <NoticeForm key={form.editing?.id ?? 'new'} initial={form.draft} editing={form.editing} rooms={rooms} devices={devices} onClose={() => setForm(null)} /> : null}
      <ErrorNote error={list.error ?? flag.error ?? status.error ?? dup.error} />
      <div className="mt-3 space-y-2" data-testid="avatar-notice-list">
        {items.length === 0 && list.isSuccess ? <EmptyState icon={<Users size={20} />} title="Nenhum aviso com avatar">Crie um aviso, escolha Gabriel, Guilherme ou os dois e programe o horário.</EmptyState> : null}
        {items.map((n) => {
          const st = n.displayStatus;
          const ended = n.status === 'ended';
          return (
            <Card key={n.id} className="flex flex-wrap items-center gap-3 !py-3" data-testid="avatar-notice-item">
              <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_CLS[st]}`}>{AVATAR_STATUS_LABELS[st]}</span>
              <span className="rounded-md bg-[var(--z3-select-soft,#efe9fd)] px-2 py-0.5 text-[11px] font-bold text-[var(--z3-select-ink,#4b2a9e)]">{CAST_MODE_LABELS[n.castMode]}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{n.title}</p>
                <p className="truncate text-xs text-[var(--z3-text-3)]">
                  {n.startDate.split('-').reverse().join('/')} {n.time}{n.repeat === 'weekly' ? ` · semanal (${n.weekdays.map((w) => WEEKDAYS[w]).join(', ')})${n.endDate ? ` até ${n.endDate.split('-').reverse().join('/')}` : ''}` : ''} · {n.durationSec}s · {n.windows.map((w) => AVATAR_WINDOW_LABELS[w]).join(', ')} · {n.rooms.length ? n.rooms.map(roomName).join(', ') : 'todas as salas'}{n.devices.length ? ` · ${n.devices.length} TV(s)` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {!ended ? <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => setForm({ draft: fromNotice(n), editing: n })} data-testid="avatar-edit"><Pencil size={14} /> Editar</button> : null}
                <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => dup.mutate(n.id)} data-testid="avatar-duplicate"><Copy size={14} /> Duplicar</button>
                {n.status === 'scheduled' ? <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => status.mutate({ id: n.id, s: 'paused' })} data-testid="avatar-pause"><Pause size={14} /> Pausar</button> : null}
                {n.status === 'paused' || n.status === 'draft' ? <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => status.mutate({ id: n.id, s: 'scheduled' })} data-testid="avatar-resume"><Play size={14} /> Programar</button> : null}
                {!ended && enabled ? <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => setOpen(open?.id === n.id && open.what === 'send' ? null : { id: n.id, what: 'send' })} data-testid="avatar-send"><Send size={14} /> Enviar agora</button> : null}
                {!ended ? <ConfirmButton className="z3-btn z3-btn-ghost !min-h-9" confirmLabel="Encerrar aviso" onConfirm={() => status.mutate({ id: n.id, s: 'ended' })} testId="avatar-end"><Square size={14} /> Encerrar</ConfirmButton> : null}
                <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => setOpen(open?.id === n.id && open.what === 'log' ? null : { id: n.id, what: 'log' })} data-testid="avatar-log-toggle"><ListChecks size={14} /> Registro</button>
              </div>
              {open?.id === n.id && open.what === 'log' ? <NoticeLog id={n.id} /> : null}
              {open?.id === n.id && open.what === 'send' ? <SendNow n={n} rooms={rooms} devices={devices} onDone={() => setOpen({ id: n.id, what: 'log' })} /> : null}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
