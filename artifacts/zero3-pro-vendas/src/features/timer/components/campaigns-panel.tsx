import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Film, Image as ImageIcon, ListChecks, Pencil, Plus, XCircle } from 'lucide-react';
import {
  type Campaign,

  CAMPAIGN_STATUS_LABELS,
  MAX_CAMPAIGN_IMAGE_CHARS,
  campaignInputSchema,
  campaignStatus,
  extractYoutubeId,
  zonedParts,
} from '@workspace/timer-engine';
import { useTimer } from '../context';
import { Card, ConfirmButton, EmptyState, ErrorNote, Field } from './ui';
import { SegmentedControl } from './ds';

const MAX_W = 1920;
const MAX_H = 1080;

/** Lê e valida a imagem; reduz para caber em 1920×1080 preservando a proporção. */
async function prepareImage(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Use uma imagem JPG, PNG ou WebP.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Arquivo acima de 15 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
      el.src = url;
    });
    const scale = Math.min(1, MAX_W / img.naturalWidth, MAX_H / img.naturalHeight);
    const width = Math.round(img.naturalWidth * scale);
    const height = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
    let dataUrl = canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.86);
    if (dataUrl.length > MAX_CAMPAIGN_IMAGE_CHARS) dataUrl = canvas.toDataURL('image/jpeg', 0.75);
    if (dataUrl.length > MAX_CAMPAIGN_IMAGE_CHARS) throw new Error('Imagem muito pesada mesmo após reduzir. Use um arquivo mais leve.');
    return { dataUrl, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Draft = Omit<Campaign, 'id' | 'cancelledAt' | 'createdByName' | 'createdAt' | 'updatedAt' | 'revision'> & { youtubeLink: string };

function emptyDraft(): Draft {
  const now = zonedParts(Date.now());
  return { title: '', kind: 'image', imageDataUrl: null, imageWidth: null, imageHeight: null, youtubeId: null, youtubeLink: '', rooms: [], date: now.date, startTime: now.time.slice(0, 5), endTime: '23:00', durationSec: 15, duringWorkout: false };
}

const STATUS_CLS: Record<string, string> = {
  cancelada: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)] line-through',
  agendada: 'bg-amber-100 text-amber-900',
  em_exibicao: 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]',
  encerrada: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)]',
};

function Preview({ d }: { d: Draft }) {
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black" data-testid="campaign-preview">
      {d.kind === 'image' && d.imageDataUrl ? <img src={d.imageDataUrl} alt="Prévia" className="absolute inset-0 h-full w-full object-contain" /> : null}
      {d.kind === 'youtube' && d.youtubeId ? <img src={`https://i.ytimg.com/vi/${d.youtubeId}/hqdefault.jpg`} alt="Miniatura do vídeo" className="absolute inset-0 h-full w-full object-contain" /> : null}
      {(d.kind === 'image' && !d.imageDataUrl) || (d.kind === 'youtube' && !d.youtubeId) ? <p className="absolute inset-0 grid place-items-center text-sm text-white/60">Prévia na TV (16:9)</p> : null}
    </div>
  );
}

function CampaignForm({ initial, editing, rooms, onClose }: { initial: Draft; editing: Campaign | null; rooms: Array<{ id: string; name: string }>; onClose: () => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>(initial);
  const [imgError, setImgError] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const { youtubeLink: _link, ...payload } = d;
  const parsed = campaignInputSchema.safeParse(payload);
  const save = useMutation({
    mutationFn: () => (editing ? backend.updateCampaign(editing.id, editing.revision, payload) : backend.createCampaign(payload)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'campaigns'] });
      onClose();
    },
  });
  const untilEnd = d.kind === 'youtube' && d.durationSec === null;
  return (
    <Card className="mt-3 grid gap-4 lg:grid-cols-[1fr_360px]" data-testid="campaign-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Título"><input className="z3-input" maxLength={80} value={d.title} onChange={(e) => set({ title: e.target.value })} data-testid="campaign-title" /></Field>
        <Field label="Tipo">
          <SegmentedControl value={d.kind} onChange={(v) => set({ kind: v as Draft['kind'], durationSec: v === 'image' ? (d.durationSec ?? 15) : null })} label="Tipo de campanha" options={[{ value: 'image', label: 'Imagem' }, { value: 'youtube', label: 'Vídeo do YouTube' }]} />
        </Field>
        {d.kind === 'image' ? (
          <Field label="Imagem (JPG, PNG ou WebP)" hint={d.imageWidth ? `${d.imageWidth}×${d.imageHeight}px · ajustada à tela sem distorcer` : 'Reduzida para até 1920×1080 preservando a proporção.'}>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="z3-input" data-testid="campaign-file" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setImgError(null);
              try {
                const img = await prepareImage(f);
                set({ imageDataUrl: img.dataUrl, imageWidth: img.width, imageHeight: img.height });
              } catch (err) {
                setImgError((err as Error).message);
              }
            }} />
            {imgError ? <p className="mt-1 text-xs text-red-700">{imgError}</p> : null}
          </Field>
        ) : (
          <Field label="Link do YouTube" hint={d.youtubeLink && !d.youtubeId ? 'Link não reconhecido.' : d.youtubeId ? `ID ${d.youtubeId}` : 'youtube.com/watch?v=…, youtu.be/…, shorts…'}>
            <input className="z3-input" value={d.youtubeLink} onChange={(e) => set({ youtubeLink: e.target.value, youtubeId: extractYoutubeId(e.target.value) })} data-testid="campaign-youtube" />
          </Field>
        )}
        <Field label="TV / sala de destino" hint="Nenhuma marcada = todas as TVs.">
          <div className="flex flex-wrap gap-3 text-sm">
            {rooms.map((r) => (
              <label key={r.id} className="flex items-center gap-1.5"><input type="checkbox" checked={d.rooms.includes(r.id)} onChange={(e) => set({ rooms: e.target.checked ? [...d.rooms, r.id] : d.rooms.filter((x) => x !== r.id) })} /> {r.name}</label>
            ))}
          </div>
        </Field>
        <Field label="Data (Brasília)"><input type="date" className="z3-input" value={d.date} onChange={(e) => set({ date: e.target.value })} data-testid="campaign-date" /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Início"><input type="time" className="z3-input" value={d.startTime} onChange={(e) => set({ startTime: e.target.value })} data-testid="campaign-start" /></Field>
          <Field label="Fim da janela"><input type="time" className="z3-input" value={d.endTime} onChange={(e) => set({ endTime: e.target.value })} data-testid="campaign-end" /></Field>
        </div>
        <Field label="Duração na tela" hint={d.kind === 'youtube' ? 'O vídeo termina no fim dele ou no fim da janela, o que vier antes.' : 'Segundos com a imagem na tela.'}>
          {d.kind === 'youtube' ? (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={untilEnd} onChange={(e) => set({ durationSec: e.target.checked ? null : 60 })} /> Até o fim do vídeo</label>
          ) : null}
          {!untilEnd ? <input type="number" min={3} max={1800} className="z3-input mt-1 w-32" value={d.durationSec ?? 15} onChange={(e) => set({ durationSec: Math.max(3, Number(e.target.value) || 3) })} data-testid="campaign-duration" /> : null}
        </Field>
        <Field label="Durante o treino" hint="Padrão: só na espera ou em etapa livre. Com a opção, entra no horário e o cronômetro continua visível e contando.">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.duringWorkout} onChange={(e) => set({ duringWorkout: e.target.checked })} data-testid="campaign-during-workout" /> Exibir no horário mesmo durante treino</label>
        </Field>
      </div>
      <div className="space-y-3">
        <Preview d={d} />
        {!parsed.success ? <p className="text-xs text-amber-800" data-testid="campaign-invalid">{parsed.error.issues[0]?.message}</p> : null}
        <div className="flex gap-2">
          <button className="z3-btn z3-btn-primary" disabled={!parsed.success || save.isPending} onClick={() => save.mutate()} data-testid="campaign-save">{editing ? 'Salvar alterações' : 'Agendar'}</button>
          <button className="z3-btn z3-btn-ghost" onClick={onClose}>Cancelar edição</button>
        </div>
        <ErrorNote error={save.error} />
      </div>
    </Card>
  );
}

function CampaignLog({ id }: { id: string }) {
  const { backend } = useTimer();
  const log = useQuery({ queryKey: ['timer', backend.kind, 'campaigns', 'log', id], queryFn: () => backend.campaignLog(id) });
  const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return (
    <ul className="mt-2 w-full space-y-1 text-xs" data-testid="campaign-log">
      {(log.data ?? []).map((l, i) => <li key={i} className="rounded bg-[var(--z3-surface-2)] px-2 py-1">{fmt(l.createdAt)} · {l.event}{l.detail ? ` · ${l.detail}` : ''}</li>)}
      {log.data?.length === 0 ? <li className="text-[var(--z3-text-3)]">Ainda não exibida.</li> : null}
    </ul>
  );
}

/** Administrativo → TV → Avisos: campanhas de imagem e vídeo (V1.6). */
export function CampaignsPanel({ rooms }: { rooms: Array<{ id: string; name: string }> }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['timer', backend.kind, 'campaigns'], queryFn: () => backend.listCampaigns(), refetchInterval: 30_000 });
  const [form, setForm] = useState<{ draft: Draft; editing: Campaign | null } | null>(null);
  const [logOpen, setLogOpen] = useState<string | null>(null);
  const cancel = useMutation({ mutationFn: (id: string) => backend.cancelCampaign(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'campaigns'] }) });
  const edit = useMutation({
    mutationFn: (id: string) => backend.getCampaign(id),
    onSuccess: (c) => setForm({ editing: c, draft: { title: c.title, kind: c.kind, imageDataUrl: c.imageDataUrl, imageWidth: c.imageWidth, imageHeight: c.imageHeight, youtubeId: c.youtubeId, rooms: c.rooms, date: c.date, startTime: c.startTime, endTime: c.endTime, durationSec: c.durationSec, duringWorkout: c.duringWorkout, youtubeLink: c.youtubeId ? `https://youtu.be/${c.youtubeId}` : '' } }),
  });
  const now = Date.now();
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? id;
  return (
    <section className="mt-6" data-testid="campaigns-panel">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold">Imagem e vídeo na TV</h2>
          <p className="text-sm text-[var(--z3-text-3)]">Campanhas com janela em horário de Brasília. Por padrão entram na espera ou em etapa livre; o cronômetro nunca para.</p>
        </div>
        <button className="z3-btn z3-btn-primary" onClick={() => setForm({ draft: emptyDraft(), editing: null })} data-testid="button-new-campaign"><Plus size={15} /> Nova campanha</button>
      </div>
      {form ? <CampaignForm key={form.editing?.id ?? 'new'} initial={form.draft} editing={form.editing} rooms={rooms} onClose={() => setForm(null)} /> : null}
      <ErrorNote error={list.error ?? cancel.error ?? edit.error} />
      <div className="mt-3 space-y-2" data-testid="campaign-list">
        {list.data?.length === 0 ? <EmptyState icon={<Film size={20} />} title="Nenhuma campanha">Agende uma imagem ou um vídeo do YouTube para a TV.</EmptyState> : null}
        {(list.data ?? []).map((c) => {
          const st = campaignStatus(c, now);
          return (
            <Card key={c.id} className="flex flex-wrap items-center gap-3 !py-3" data-testid="campaign-item">
              <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_CLS[st]}`}>{CAMPAIGN_STATUS_LABELS[st]}</span>
              {c.kind === 'image' ? <ImageIcon size={16} aria-label="Imagem" /> : <Film size={16} aria-label="Vídeo" />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{c.title}</p>
                <p className="truncate text-xs text-[var(--z3-text-3)]">{c.date.split('-').reverse().join('/')} · {c.startTime}–{c.endTime} · {c.kind === 'image' ? `${c.durationSec}s` : c.durationSec ? `${c.durationSec}s` : 'até o fim do vídeo'} · {c.rooms.length ? c.rooms.map(roomName).join(', ') : 'todas as TVs'}{c.duringWorkout ? ' · também durante treino' : ''}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => setLogOpen(logOpen === c.id ? null : c.id)} data-testid="campaign-log-toggle"><ListChecks size={14} /> Registro</button>
                {!c.cancelledAt && st !== 'encerrada' ? <button className="z3-btn z3-btn-ghost !min-h-9" onClick={() => edit.mutate(c.id)} data-testid="campaign-edit"><Pencil size={14} /> Editar</button> : null}
                {!c.cancelledAt && st !== 'encerrada' ? <ConfirmButton className="z3-btn z3-btn-ghost !min-h-9" confirmLabel="Cancelar campanha" onConfirm={() => cancel.mutate(c.id)} testId="campaign-cancel"><XCircle size={14} /> Cancelar</ConfirmButton> : null}
              </div>
              {logOpen === c.id ? <CampaignLog id={c.id} /> : null}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
