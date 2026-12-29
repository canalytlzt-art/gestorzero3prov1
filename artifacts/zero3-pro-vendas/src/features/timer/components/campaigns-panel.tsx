import { type ReactNode, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Film, Image as ImageIcon, Instagram, ListChecks, Music2, Pencil, Plus, XCircle, Youtube } from 'lucide-react';
import {
  type Campaign,
  type CampaignKind,
  CAMPAIGN_DURATION_PRESETS,
  CAMPAIGN_KIND_LABELS,
  CAMPAIGN_STATUS_LABELS,
  MAX_CAMPAIGN_DURATION_SEC,
  MAX_CAMPAIGN_IMAGE_CHARS,
  campaignInputSchema,
  campaignStatus,
  campaignWindow,
  detectVideoLink,
  formatCampaignDuration,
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

type Draft = Omit<Campaign, 'id' | 'cancelledAt' | 'createdByName' | 'createdAt' | 'updatedAt' | 'revision'> & { videoLink: string };

function emptyDraft(): Draft {
  const now = zonedParts(Date.now());
  return { title: '', kind: 'image', imageDataUrl: null, imageWidth: null, imageHeight: null, youtubeId: null, videoId: null, videoUrl: null, videoLink: '', rooms: [], date: now.date, startTime: now.time.slice(0, 5), endTime: '23:00', durationSec: 15, duringWorkout: false };
}

/** Link para reabrir uma campanha salva no formulário. */
function linkOf(c: Campaign): string {
  if (c.videoUrl) return c.videoUrl;
  if (c.kind === 'youtube' && c.youtubeId) return `https://youtu.be/${c.youtubeId}`;
  if (c.kind === 'tiktok' && c.videoId) return `https://www.tiktok.com/video/${c.videoId}`;
  if (c.kind === 'instagram' && c.videoId) return `https://www.instagram.com/reel/${c.videoId}/`;
  return '';
}

export function KindIcon({ kind, size = 16 }: { kind: CampaignKind; size?: number }) {
  if (kind === 'image') return <ImageIcon size={size} aria-label="Imagem" />;
  if (kind === 'youtube') return <Youtube size={size} aria-label="YouTube" />;
  if (kind === 'tiktok') return <Music2 size={size} aria-label="TikTok" />;
  if (kind === 'instagram') return <Instagram size={size} aria-label="Instagram" />;
  return <Film size={size} aria-label="Vídeo" />;
}

const UNITS = [
  { value: 'sec', label: 'segundos', sec: 1 },
  { value: 'min', label: 'minutos', sec: 60 },
  { value: 'hour', label: 'horas', sec: 3600 },
] as const;
type Unit = (typeof UNITS)[number]['value'];
const unitFor = (sec: number): Unit => (sec >= 3600 && sec % 3600 === 0 ? 'hour' : sec >= 60 && sec % 60 === 0 ? 'min' : 'sec');

/** Grupo rotulado sem <label> (botões dentro de <label> disparam o primeiro ao clicar no texto). */
function Group({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 text-sm" role="group" aria-label={label}>
      <span className="font-semibold text-[var(--z3-text-2)]">{label}</span>
      {children}
      {hint ? <span className="text-xs text-[var(--z3-text-3)]">{hint}</span> : null}
    </div>
  );
}

/** Duração na tela: 5, 10, 15, 20 s, personalizado (segundos, minutos ou horas) ou até o fim do vídeo. */
function DurationPicker({ d, set }: { d: Draft; set: (p: Partial<Draft>) => void }) {
  const canUntilEnd = d.kind === 'youtube' || d.kind === 'tiktok';
  const isPreset = d.durationSec !== null && (CAMPAIGN_DURATION_PRESETS as readonly number[]).includes(d.durationSec);
  const [custom, setCustom] = useState(d.durationSec !== null && !isPreset);
  const [unit, setUnit] = useState<Unit>(unitFor(d.durationSec ?? 60));
  const unitSec = UNITS.find((u) => u.value === unit)!.sec;
  const value = d.durationSec === null ? 1 : Math.max(1, Math.round((d.durationSec / unitSec) * 100) / 100);
  const setValue = (v: number, uSec = unitSec) => set({ durationSec: Math.min(MAX_CAMPAIGN_DURATION_SEC, Math.max(3, Math.round(v * uSec))) });
  const w = campaignWindow(d);
  const windowSec = Math.max(0, Math.round((w.endMs - w.startMs) / 1000));
  const chip = (active: boolean) => `z3-btn !min-h-9 ${active ? 'z3-btn-primary' : 'z3-btn-ghost'}`;
  return (
    <Group
      label="Tempo na tela"
      hint={
        d.durationSec === null
          ? 'O vídeo sai quando termina (ou no fim da janela, o que vier antes).'
          : `${formatCampaignDuration(d.durationSec)} na tela${d.kind === 'youtube' || d.kind === 'tiktok' ? ' · vídeo mais curto repete até completar' : ''}${windowSec && d.durationSec > windowSec ? ` · atenção: a janela tem só ${formatCampaignDuration(windowSec)}, a campanha sai no fim dela` : ''}`
      }
    >
      <div className="flex flex-wrap gap-1.5" data-testid="campaign-duration-presets">
        {CAMPAIGN_DURATION_PRESETS.map((sec) => (
          <button key={sec} type="button" className={chip(!custom && d.durationSec === sec)} aria-pressed={!custom && d.durationSec === sec} onClick={() => { setCustom(false); set({ durationSec: sec }); }} data-testid={`campaign-duration-${sec}`}>{sec} s</button>
        ))}
        <button type="button" className={chip(custom && d.durationSec !== null)} aria-pressed={custom && d.durationSec !== null} onClick={() => { setCustom(true); if (d.durationSec === null || isPreset) { setUnit('min'); set({ durationSec: 60 }); } }} data-testid="campaign-duration-custom">Personalizado</button>
        {canUntilEnd ? <button type="button" className={chip(d.durationSec === null)} aria-pressed={d.durationSec === null} onClick={() => { setCustom(false); set({ durationSec: null }); }} data-testid="campaign-duration-end">Até o fim do vídeo</button> : null}
      </div>
      {custom && d.durationSec !== null ? (
        <div className="flex items-center gap-2">
          <input type="number" min={1} step="any" className="z3-input !w-28" aria-label="Quantidade" value={value} onChange={(e) => setValue(Number(e.target.value) || 1)} data-testid="campaign-duration" />
          <select className="z3-input !w-36" aria-label="Unidade" value={unit} onChange={(e) => { const u = e.target.value as Unit; setUnit(u); setValue(value, UNITS.find((x) => x.value === u)!.sec); }} data-testid="campaign-duration-unit">
            {UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
          </select>
          <span className="whitespace-nowrap text-xs text-[var(--z3-text-3)]">de 3 s até 6 h</span>
        </div>
      ) : null}
    </Group>
  );
}

const STATUS_CLS: Record<string, string> = {
  cancelada: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)] line-through',
  agendada: 'bg-amber-100 text-amber-900',
  em_exibicao: 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)]',
  encerrada: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)]',
};

function Preview({ d }: { d: Draft }) {
  const vertical = (d.kind === 'tiktok' || d.kind === 'instagram') && d.videoId;
  const empty = (d.kind === 'image' && !d.imageDataUrl) || (d.kind === 'youtube' && !d.youtubeId) || ((d.kind === 'tiktok' || d.kind === 'instagram') && !d.videoId);
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-[var(--z3-graphite,#15171d)]" data-testid="campaign-preview" data-preview-kind={d.kind}>
      {d.kind === 'image' && d.imageDataUrl ? <img src={d.imageDataUrl} alt="Prévia" className="absolute inset-0 h-full w-full object-contain" /> : null}
      {d.kind === 'youtube' && d.youtubeId ? <img src={`https://i.ytimg.com/vi/${d.youtubeId}/hqdefault.jpg`} alt="Miniatura do vídeo" className="absolute inset-0 h-full w-full object-contain" /> : null}
      {vertical ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_20%_30%,rgba(4,190,223,0.25),transparent_55%),radial-gradient(circle_at_80%_70%,rgba(132,85,234,0.3),transparent_55%)]">
          <iframe
            title={`Prévia do ${CAMPAIGN_KIND_LABELS[d.kind]}`}
            src={d.kind === 'tiktok' ? `https://www.tiktok.com/player/v1/${d.videoId}?rel=0&music_info=0&description=0` : `https://www.instagram.com/reel/${d.videoId}/embed/`}
            className="h-[96%] aspect-[9/16] rounded-lg border-0 bg-black"
            allow="autoplay; encrypted-media; fullscreen"
            scrolling="no"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      ) : null}
      {empty ? <p className="absolute inset-0 grid place-items-center text-sm text-white/60">Prévia na TV (16:9)</p> : null}
    </div>
  );
}

function CampaignForm({ initial, editing, rooms, onClose }: { initial: Draft; editing: Campaign | null; rooms: Array<{ id: string; name: string }>; onClose: () => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>(initial);
  const [imgError, setImgError] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const { videoLink: _link, ...payload } = d;
  const parsed = campaignInputSchema.safeParse(payload);
  const mode: 'image' | 'video' = d.kind === 'image' ? 'image' : 'video';
  const detected = d.videoLink.trim() ? detectVideoLink(d.videoLink) : null;
  // Link curto do TikTok (vm.tiktok.com/…): o servidor segue o redirecionamento e devolve o ID.
  const resolve = useMutation({
    mutationFn: (link: string) => backend.resolveVideoLink(link),
    onSuccess: (r, link) => setD((x) => (x.videoLink !== link ? x : { ...x, kind: r.kind, youtubeId: r.kind === 'youtube' ? r.id : null, videoId: r.kind === 'youtube' ? null : r.id })),
  });
  const shortLink = detected?.short ? d.videoLink : null;
  useEffect(() => {
    if (!shortLink) return;
    const t = window.setTimeout(() => resolve.mutate(shortLink), 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortLink]);
  const onLink = (text: string) => {
    const found = text.trim() ? detectVideoLink(text) : null;
    const base: Partial<Draft> = { videoLink: text, videoUrl: text.trim().slice(0, 300) || null };
    if (!found || found.short) return set({ ...base, kind: found?.kind ?? (d.kind === 'image' ? 'youtube' : d.kind), youtubeId: null, videoId: null });
    const durationSec = found.kind === 'instagram' && d.durationSec === null ? 15 : d.durationSec;
    set({ ...base, kind: found.kind, youtubeId: found.kind === 'youtube' ? found.id : null, videoId: found.kind === 'youtube' ? null : found.id, durationSec });
  };
  const linkHint = !d.videoLink.trim()
    ? 'Cole o link do vídeo: YouTube (watch, youtu.be, Shorts), TikTok (link do vídeo ou link curto) ou Instagram (Reel ou post).'
    : detected?.short
      ? resolve.isPending ? 'Abrindo o link curto do TikTok…' : resolve.isError ? (resolve.error as Error).message : d.videoId ? `TikTok reconhecido (vídeo ${d.videoId})` : 'Link curto do TikTok'
      : detected ? `${CAMPAIGN_KIND_LABELS[detected.kind]} reconhecido` : 'Link não reconhecido: use um link de vídeo do YouTube, do TikTok ou do Instagram.';
  const invalidMsg = mode === 'video' && !detected && d.videoLink.trim() ? 'Link não reconhecido.' : parsed.success ? null : parsed.error.issues[0]?.message;
  const save = useMutation({
    mutationFn: () => (editing ? backend.updateCampaign(editing.id, editing.revision, payload) : backend.createCampaign(payload)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['timer', backend.kind, 'campaigns'] });
      onClose();
    },
  });
  return (
    <Card className="mt-3 grid gap-4 lg:grid-cols-[1fr_360px]" data-testid="campaign-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Título"><input className="z3-input" maxLength={80} value={d.title} onChange={(e) => set({ title: e.target.value })} data-testid="campaign-title" /></Field>
        <Group label="Tipo">
          <SegmentedControl value={mode} onChange={(v) => (v === 'image' ? set({ kind: 'image', durationSec: d.durationSec ?? 15 }) : onLink(d.videoLink))} label="Tipo de campanha" options={[{ value: 'image', label: 'Imagem' }, { value: 'video', label: 'Vídeo por link' }]} />
        </Group>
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
          <div className="sm:col-span-2">
            <Field label="Link do vídeo (YouTube, TikTok ou Instagram)" hint={linkHint}>
              <div className="flex items-center gap-2">
                {detected ? <span className="inline-flex items-center gap-1 rounded-md bg-[var(--z3-select-soft,#efe9fd)] px-2 py-1 text-xs font-bold text-[var(--z3-select-ink,#5b34c4)]" data-testid="campaign-platform"><KindIcon kind={detected.kind} size={13} /> {CAMPAIGN_KIND_LABELS[detected.kind]}</span> : null}
                <input className="z3-input flex-1" inputMode="url" placeholder="https://…" value={d.videoLink} onChange={(e) => onLink(e.target.value)} data-testid="campaign-video-link" />
              </div>
            </Field>
            {d.kind === 'instagram' ? (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="campaign-instagram-note">
                O Instagram não deixa o Reel começar sozinho fora do app. Na TV aparece o post (capa, perfil e legenda) pelo tempo escolhido, e o vídeo só toca se alguém tocar na tela. Para o vídeo rodar sozinho, publique o mesmo vídeo no YouTube ou no TikTok e cole esse link.
              </p>
            ) : null}
          </div>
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
        <div className="sm:col-span-2"><DurationPicker key={d.kind === 'image' ? 'img' : 'vid'} d={d} set={set} /></div>
        <Field label="Durante o treino" hint="Padrão: só na espera ou em etapa livre. Com a opção, entra no horário e o cronômetro continua visível e contando.">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.duringWorkout} onChange={(e) => set({ duringWorkout: e.target.checked })} data-testid="campaign-during-workout" /> Exibir no horário mesmo durante treino</label>
        </Field>
      </div>
      <div className="space-y-3">
        <Preview d={d} />
        {invalidMsg ? <p className="text-xs text-amber-800" data-testid="campaign-invalid">{invalidMsg}</p> : null}
        <div className="flex gap-2">
          <button className="z3-btn z3-btn-primary" disabled={!parsed.success || save.isPending || resolve.isPending} onClick={() => save.mutate()} data-testid="campaign-save">{editing ? 'Salvar alterações' : 'Agendar'}</button>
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
    onSuccess: (c) => setForm({ editing: c, draft: { title: c.title, kind: c.kind, imageDataUrl: c.imageDataUrl, imageWidth: c.imageWidth, imageHeight: c.imageHeight, youtubeId: c.youtubeId, videoId: c.videoId, videoUrl: c.videoUrl, rooms: c.rooms, date: c.date, startTime: c.startTime, endTime: c.endTime, durationSec: c.durationSec, duringWorkout: c.duringWorkout, videoLink: linkOf(c) } }),
  });
  const now = Date.now();
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? id;
  return (
    <section className="mt-6" data-testid="campaigns-panel">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold">Imagem e vídeo na TV</h2>
          <p className="text-sm text-[var(--z3-text-3)]">Imagem ou vídeo do YouTube, TikTok ou Instagram, com janela em horário de Brasília e tempo na tela de 5 s a 6 h. Por padrão entram na espera ou em etapa livre; o cronômetro nunca para.</p>
        </div>
        <button className="z3-btn z3-btn-primary" onClick={() => setForm({ draft: emptyDraft(), editing: null })} data-testid="button-new-campaign"><Plus size={15} /> Nova campanha</button>
      </div>
      {form ? <CampaignForm key={form.editing?.id ?? 'new'} initial={form.draft} editing={form.editing} rooms={rooms} onClose={() => setForm(null)} /> : null}
      <ErrorNote error={list.error ?? cancel.error ?? edit.error} />
      <div className="mt-3 space-y-2" data-testid="campaign-list">
        {list.data?.length === 0 ? <EmptyState icon={<Film size={20} />} title="Nenhuma campanha">Agende uma imagem ou cole o link de um vídeo do YouTube, TikTok ou Instagram.</EmptyState> : null}
        {(list.data ?? []).map((c) => {
          const st = campaignStatus(c, now);
          return (
            <Card key={c.id} className="flex flex-wrap items-center gap-3 !py-3" data-testid="campaign-item">
              <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_CLS[st]}`}>{CAMPAIGN_STATUS_LABELS[st]}</span>
              <KindIcon kind={c.kind} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{c.title}</p>
                <p className="truncate text-xs text-[var(--z3-text-3)]">{c.date.split('-').reverse().join('/')} · {c.startTime}–{c.endTime} · {CAMPAIGN_KIND_LABELS[c.kind]} · {formatCampaignDuration(c.durationSec)} · {c.rooms.length ? c.rooms.map(roomName).join(', ') : 'todas as TVs'}{c.duringWorkout ? ' · também durante treino' : ''}</p>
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
