import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Dumbbell, ExternalLink, MessageCircle, PlayCircle, Send, Trash2, X } from 'lucide-react';
import { categoryLabel, formatKg, type ProgramContent, type SuggestedLoad } from '@workspace/timer-engine';
import { BrandLogo } from '@/components/brand-logo';
import type { TimerBackend, WorkoutComment, WorkoutVideo } from '../backend/types';
import { ErrorNote } from './ui';

/**
 * "Tablet" do treino (28/12/2026): modal quase em tela cheia, bom para print, com as etapas como
 * aparecem na aula, vídeos demonstrativos e comentários (gerais ou de uma etapa, com a etapa numa
 * etiqueta azul). Usado no app do aluno e no Gestor (Alunos → Treinos enviados).
 */

/** Link de vídeo → endereço de incorporação (YouTube sem cookies ou Vimeo). null = abrir fora. */
export function videoEmbedUrl(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let yt: string | null = null;
  if (host === 'youtu.be') yt = u.pathname.slice(1).split('/')[0] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') yt = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
      yt = m?.[1] ?? null;
    }
  }
  if (yt && /^[\w-]{6,20}$/.test(yt)) {
    const start = Number.parseInt(u.searchParams.get('t') ?? u.searchParams.get('start') ?? '', 10);
    return `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0&playsinline=1${Number.isFinite(start) && start > 0 ? `&start=${start}` : ''}`;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = u.pathname.match(/(\d{6,12})/)?.[1];
    if (id) return `https://player.vimeo.com/video/${id}?autoplay=1`;
  }
  return null;
}

/** Link roxo-claro (cor da marca) com o título do vídeo. */
export function VideoLink({ video, onOpen }: { video: Pick<WorkoutVideo, 'title' | 'url'>; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--z3-purple-soft,#f1ebfd)] px-3 py-1 text-xs font-bold text-[var(--z3-purple-ink,#6a3bd6)] transition hover:bg-[#e6dafc] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--z3-purple,#8455ea)]"
      data-testid="video-link"
    >
      <PlayCircle size={14} className="shrink-0" />
      <span className="truncate">{video.title}</span>
    </button>
  );
}

/** Vídeo por cima do tablet; "Voltar" (ou Esc) fecha na hora. */
export function VideoOverlay({ video, onClose }: { video: Pick<WorkoutVideo, 'title' | 'url'>; onClose: () => void }) {
  const embed = videoEmbedUrl(video.url);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-black/95 text-white" role="dialog" aria-modal="true" aria-label={`Vídeo: ${video.title}`} data-testid="video-overlay">
      <div className="flex items-center gap-3 px-3 py-3 sm:px-5">
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-extrabold text-[#15171d] hover:bg-white/90" autoFocus data-testid="video-back">
          <ArrowLeft size={16} /> Voltar
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-bold text-white/85">{video.title}</p>
      </div>
      <div className="flex flex-1 items-center justify-center px-2 pb-4 sm:px-6">
        {embed ? (
          <div className="aspect-video w-full max-w-5xl overflow-hidden rounded-2xl bg-black" style={{ maxHeight: 'calc(100dvh - 90px)' }}>
            <iframe
              src={embed}
              title={video.title}
              className="h-full w-full"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        ) : (
          <div className="max-w-sm text-center">
            <p className="text-sm text-white/75">Este link não pode ser exibido aqui.</p>
            <a href={video.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--z3-purple,#8455ea)] px-4 py-2 text-sm font-bold text-white">
              <ExternalLink size={15} /> Abrir o vídeo
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

/** Etiqueta azul com o nome da etapa. */
export function StepChip({ label }: { label: string }) {
  return <span className="inline-flex max-w-full items-center rounded-full bg-[var(--z3-cyan-soft,#e3f7fb)] px-2 py-0.5 text-[11px] font-bold text-[var(--z3-cyan-ink,#056f83)]" data-testid="comment-step-chip"><span className="truncate">{label}</span></span>;
}

/** Cargas sugeridas pelo PR (ex.: "75% · 75 kg"); o aluno decide se usa. */
export function LoadChips({ loads, compact = false }: { loads: SuggestedLoad[]; compact?: boolean }) {
  if (!loads.length) return null;
  return (
    <div className={`${compact ? 'mt-2' : 'mt-3'} rounded-xl border border-[#9fe3f1] bg-[#ecfafd] px-3 py-2`} data-testid="suggested-loads">
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--z3-cyan-ink,#056f83)]"><Dumbbell size={12} /> Sua carga pelo PR · {loads[0]!.movementName}{new Set(loads.map((l) => l.movementId)).size > 1 ? ' e outros' : ''}</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {loads.map((l) => (
          <span key={`${l.movementId}-${l.percent}`} className="rounded-lg bg-white px-2 py-1 text-xs font-semibold shadow-sm" data-testid="suggested-load">
            <span className="text-[var(--z3-text-3)]">{new Set(loads.map((x) => x.movementId)).size > 1 ? `${l.movementName} ` : ''}{l.percent}%</span> <b className="z3-digits text-[var(--z3-text)]">{formatKg(l.kg)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

const fmtTime = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function WorkoutTablet({
  workoutId, as, backend, title, subtitle, badge, notes, content, videos, footer, onClose, loads = [],
}: {
  workoutId: string;
  as: 'student' | 'staff';
  backend: TimerBackend;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  notes: string;
  content: ProgramContent | null;
  videos: WorkoutVideo[];
  footer?: ReactNode;
  onClose: () => void;
  /** Cargas sugeridas pelo PR do aluno (só no app do aluno). */
  loads?: SuggestedLoad[];
}) {
  const qc = useQueryClient();
  const [video, setVideo] = useState<WorkoutVideo | null>(null);
  const videoOpen = useRef(false);
  videoOpen.current = !!video;
  const [text, setText] = useState('');
  const [blockId, setBlockId] = useState<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const key = ['workout-comments', backend.kind, as, workoutId];
  const comments = useQuery({ queryKey: key, queryFn: () => backend.listWorkoutComments(workoutId, as), refetchInterval: 30_000 });
  const send = useMutation({
    mutationFn: () => backend.addWorkoutComment(workoutId, as, { text: text.trim(), blockId }),
    onSuccess: (list) => {
      qc.setQueryData<WorkoutComment[]>(key, list);
      setText('');
      qc.invalidateQueries({ queryKey: [as === 'student' ? 'student' : 'timer', backend.kind] });
    },
  });
  const remove = useMutation({
    mutationFn: (commentId: string) => backend.deleteWorkoutComment(workoutId, as, commentId),
    onSuccess: (list) => {
      qc.setQueryData<WorkoutComment[]>(key, list);
      qc.invalidateQueries({ queryKey: [as === 'student' ? 'student' : 'timer', backend.kind] });
    },
  });
  const blocks = content?.blocks ?? [];
  const labelOf = useMemo(() => new Map(blocks.map((b) => [b.id, b.name.trim() || categoryLabel(b)])), [blocks]);
  const generalVideos = videos.filter((v) => !v.blockId || !labelOf.has(v.blockId));

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      // Com o vídeo aberto, Esc fecha só o vídeo (o tablet continua).
      if (e.key === 'Escape' && !videoOpen.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const commentOn = (id: string | null) => {
    setBlockId(id);
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-[#15171d]/70 p-0 backdrop-blur-sm sm:p-4" role="dialog" aria-modal="true" aria-label={`Treino: ${title}`} data-testid="workout-tablet">
      <div className="mx-auto flex h-full max-w-6xl flex-col overflow-hidden bg-[var(--z3-bg,#f3f5f8)] shadow-2xl sm:rounded-[28px] sm:border-[6px] sm:border-[#15171d]">
        <header className="flex items-center gap-3 bg-[#15171d] px-4 py-3 text-white sm:px-6">
          <BrandLogo tone="dark" height={18} className="hidden shrink-0 sm:block" />
          <div className="min-w-0 flex-1 sm:border-l sm:border-white/15 sm:pl-3">
            <p className="truncate text-base font-extrabold sm:text-lg" data-testid="tablet-title">{title}</p>
            {subtitle ? <p className="truncate text-xs text-white/60">{subtitle}</p> : null}
          </div>
          {badge}
          <button type="button" onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Fechar treino" data-testid="tablet-close"><X size={18} /></button>
        </header>
        <div className="h-1 shrink-0 bg-gradient-to-r from-[#04bedf] to-[#8455ea]" aria-hidden />

        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[1fr_380px] lg:overflow-hidden">
          <section className="space-y-3 p-4 sm:p-6 lg:overflow-y-auto" aria-label="Etapas do treino">
            {generalVideos.length ? (
              <div className="flex flex-wrap items-center gap-2" data-testid="tablet-general-videos">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--z3-text-3)]">Vídeos</span>
                {generalVideos.map((v, i) => <VideoLink key={`${v.url}-${i}`} video={v} onOpen={() => setVideo(v)} />)}
              </div>
            ) : null}
            {notes ? <p className="whitespace-pre-wrap rounded-2xl bg-white p-4 text-sm shadow-sm">{notes}</p> : null}
            {blocks.map((b, i) => {
              const stepVideos = videos.filter((v) => v.blockId === b.id);
              const count = (comments.data ?? []).filter((c) => c.blockId === b.id).length;
              return (
                <article key={b.id} className="rounded-2xl border border-[var(--z3-border)] bg-white p-4 shadow-sm" data-testid="tablet-step">
                  <div className="flex items-start gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#15171d] font-[family-name:var(--z3-font-digits)] text-sm font-bold text-[var(--z3-cyan,#04bedf)]">{String(i + 1).padStart(2, '0')}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--z3-cyan-ink,#056f83)]">{categoryLabel(b)}</p>
                      <p className="text-base font-extrabold leading-tight">{b.name || categoryLabel(b)}</p>
                    </div>
                  </div>
                  {b.description ? <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--z3-text-2)]">{b.description}</p> : null}
                  {b.movements.length ? (
                    <ul className="mt-2 space-y-1 text-sm">
                      {b.movements.map((m) => (
                        <li key={m.id} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--z3-purple,#8455ea)]" /><span>{[m.reps, m.name, m.load].filter(Boolean).join(' ')}</span></li>
                      ))}
                    </ul>
                  ) : null}
                  <LoadChips loads={loads.filter((l) => l.blockId === b.id)} />
                  {b.variants.rx || b.variants.scaled || b.variants.beginner ? (
                    <p className="mt-2 text-xs text-[var(--z3-text-3)]">{[b.variants.rx && `RX: ${b.variants.rx}`, b.variants.scaled && `Scaled: ${b.variants.scaled}`, b.variants.beginner && `Iniciante: ${b.variants.beginner}`].filter(Boolean).join(' · ')}</p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {stepVideos.map((v, j) => <VideoLink key={`${v.url}-${j}`} video={v} onOpen={() => setVideo(v)} />)}
                    <button type="button" onClick={() => commentOn(b.id)} className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-[var(--z3-text-2)] hover:bg-[var(--z3-bg,#f3f5f8)]" data-testid="button-comment-step">
                      <MessageCircle size={13} /> {count ? `${count} · ` : ''}Comentar etapa
                    </button>
                  </div>
                </article>
              );
            })}
            {content?.publicNotes ? <p className="whitespace-pre-wrap text-xs text-[var(--z3-text-3)]">{content.publicNotes}</p> : null}
            {footer ? <div className="pt-1">{footer}</div> : null}
          </section>

          <aside className="flex min-h-[420px] flex-col border-t border-[var(--z3-border)] bg-white lg:min-h-0 lg:border-l lg:border-t-0" aria-label="Comentários">
            <div className="flex items-center gap-2 px-4 pb-2 pt-4">
              <MessageCircle size={16} className="text-[var(--z3-purple,#8455ea)]" />
              <p className="text-sm font-extrabold">Comentários</p>
              <span className="text-xs text-[var(--z3-text-3)]">todos deste treino veem</span>
            </div>
            <ErrorNote error={comments.error ?? remove.error} />
            <ol className="flex-1 space-y-2 overflow-y-auto px-4 pb-3" data-testid="comments-list">
              {(comments.data ?? []).length === 0 && !comments.isLoading ? <li className="rounded-xl bg-[var(--z3-bg,#f3f5f8)] p-3 text-center text-xs text-[var(--z3-text-3)]">Nenhum comentário ainda. Comente o treino ou uma etapa.</li> : null}
              {(comments.data ?? []).map((c) => (
                <li key={c.id} className={`rounded-2xl p-3 text-sm ${c.mine ? 'ml-6 bg-[var(--z3-purple-soft,#f1ebfd)]' : 'mr-6 bg-[var(--z3-bg,#f3f5f8)]'}`} data-testid="comment-item">
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-extrabold">{c.mine ? 'Você' : c.authorName}</span>
                    {c.authorKind === 'staff' ? <span className="rounded-full bg-[#15171d] px-1.5 py-px text-[10px] font-bold text-white">Coach</span> : null}
                    {c.blockLabel ? <StepChip label={c.blockLabel} /> : null}
                    <span className="ml-auto text-[10px] text-[var(--z3-text-3)]">{fmtTime(c.createdAt)}</span>
                    {c.canDelete ? (
                      <button
                        type="button"
                        className="grid h-7 w-7 place-items-center rounded-full text-[var(--z3-text-3)] hover:bg-white hover:text-[#b42323] disabled:opacity-40"
                        disabled={remove.isPending}
                        onClick={() => { if (window.confirm(c.mine ? 'Apagar o seu comentário?' : `Apagar o comentário de ${c.authorName}?`)) remove.mutate(c.id); }}
                        aria-label="Apagar comentário"
                        title={as === 'student' ? 'Você pode apagar o seu comentário até 10 minutos depois de enviar.' : 'Apagar comentário'}
                        data-testid="button-delete-comment"
                      >
                        <Trash2 size={13} />
                      </button>
                    ) : null}
                  </div>
                  <p className="whitespace-pre-wrap break-words">{c.text}</p>
                </li>
              ))}
            </ol>
            <form
              className="space-y-2 border-t border-[var(--z3-border)] p-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim() && !send.isPending) send.mutate();
              }}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-[var(--z3-text-3)]">Sobre:</span>
                <button type="button" className="z3-chip" aria-pressed={blockId === null} onClick={() => setBlockId(null)}>Geral</button>
                {blockId && labelOf.has(blockId) ? <StepChip label={labelOf.get(blockId)!} /> : null}
                {blocks.length ? (
                  <select className="z3-input !min-h-8 !w-auto !py-0 text-xs" value={blockId ?? ''} onChange={(e) => setBlockId(e.target.value || null)} aria-label="Etapa do comentário" data-testid="comment-step-select">
                    <option value="">Escolher etapa…</option>
                    {blocks.map((b, i) => <option key={b.id} value={b.id}>{String(i + 1).padStart(2, '0')} · {labelOf.get(b.id)}</option>)}
                  </select>
                ) : null}
              </div>
              <div className="flex items-end gap-2">
                <textarea
                  ref={composerRef}
                  className="z3-input min-h-[44px] flex-1 resize-none"
                  rows={2}
                  maxLength={500}
                  placeholder={blockId ? `Comentar em "${labelOf.get(blockId) ?? 'etapa'}"…` : 'Escreva um comentário…'}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (text.trim() && !send.isPending) send.mutate();
                    }
                  }}
                  data-testid="comment-input"
                />
                <button type="submit" className="z3-btn z3-btn-primary !min-h-[44px]" disabled={!text.trim() || send.isPending} aria-label="Enviar comentário" data-testid="button-send-comment"><Send size={16} /></button>
              </div>
              <ErrorNote error={send.error} />
            </form>
          </aside>
        </div>
      </div>
      {video ? <VideoOverlay video={video} onClose={() => setVideo(null)} /> : null}
    </div>,
    document.body,
  );
}
