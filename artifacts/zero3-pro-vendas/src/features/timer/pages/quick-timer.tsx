import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'wouter';
import { Play, Star, Zap } from 'lucide-react';
import { FORMAT_LABELS, type Block, type TimerFormat, blockSchema } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { useRoom } from '../live/use-room';
import { TimerConfigEditor, defaultTimer } from '../components/block-editor';
import { timerSummary } from '../components/block-view';
import { ConfirmButton, ErrorNote, Field, PageHeader } from '../components/ui';

const FORMATS: TimerFormat[] = ['amrap', 'for_time', 'emom', 'tabata', 'intervals', 'countdown', 'stopwatch', 'rounds_for_time', 'strength'];

export function QuickTimerPage() {
  const { backend, base } = useTimer();
  const me = useTimerMe();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const canLibrary = useCan('library.use');
  const roomId = me.data?.rooms[0]?.id ?? null;
  const { room, send } = useRoom(roomId);
  const [block, setBlock] = useState<Block>(() => blockSchema.parse({ id: crypto.randomUUID(), category: 'wod', name: 'Cronômetro rápido', timer: defaultTimer('amrap') }));
  const [prep, setPrep] = useState(10);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const favorites = useQuery({ queryKey: timerKeys.templates(backend.kind), queryFn: () => backend.listTemplates(), enabled: canLibrary });
  const saveFavorite = useMutation({
    mutationFn: () => backend.saveTemplate({ name: timerSummary(block), category: 'quick', description: 'Favorito de cronômetro', content: { blocks: [block], defaultPrepSec: prep, prepCountsAsSport: false, publicNotes: '', classDurationMin: 60 }, favorite: true, kind: 'quick_timer' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: timerKeys.templates(backend.kind) }),
  });
  const live = room?.session && (room.session.clock.status === 'running' || room.session.clock.status === 'paused');

  const start = async (blocks: Block[], prepSec: number, force = false) => {
    setBusy(true);
    setError(null);
    const load = await send({ type: 'session.loadQuick', title: blocks[0]?.name || 'Cronômetro rápido', blocks, defaultPrepSec: prepSec, force }, { label: 'Carregar cronômetro' });
    if (!load.ok) {
      setBusy(false);
      setError(load.message ?? 'Não foi possível carregar.');
      return;
    }
    const started = await send({ type: 'clock', action: 'start' }, { label: 'Iniciar' });
    setBusy(false);
    if (!started.ok) setError(started.message ?? 'Não foi possível iniciar.');
    else setLocation(`${base}/comando`);
  };

  return (
    <div className="mx-auto max-w-[820px]">
      <PageHeader eyebrow="sem cadastrar aula" title="Cronômetro rápido">Monte e inicie em segundos. Nada é salvo na biblioteca, a menos que você favorite.</PageHeader>
      {error ? <ErrorNote error={new Error(error)} /> : null}
      <div className="z3-surface space-y-4 p-4">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de timer">
          {FORMATS.map((f) => (
            <button key={f} role="radio" aria-checked={block.timer.format === f} className={`z3-btn !min-h-10 ${block.timer.format === f ? 'z3-btn-primary' : 'z3-btn-ghost'}`} onClick={() => setBlock({ ...block, timer: defaultTimer(f) })} data-testid={`quick-format-${f}`}>
              {FORMAT_LABELS[f]}
            </button>
          ))}
        </div>
        <TimerConfigEditor timer={block.timer} onChange={(timer) => setBlock({ ...block, timer })} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Preparação (s)"><input type="number" min={0} max={120} className="z3-input" value={prep} onChange={(e) => setPrep(Math.min(120, Math.max(0, Number(e.target.value) || 0)))} /></Field>
          <Field label="Nome na TV"><input className="z3-input" value={block.name} maxLength={80} onChange={(e) => setBlock({ ...block, name: e.target.value })} /></Field>
          <Field label="Som"><select className="z3-input" value={room?.audio.profile ?? 'arena'} onChange={(e) => void send({ type: 'audio.set', patch: { profile: e.target.value as 'arena' | 'classic' | 'soft' } }, { label: 'Perfil sonoro' })}><option value="arena">Arena</option><option value="classic">Clássico</option><option value="soft">Suave</option></select></Field>
        </div>
        <p className="text-sm text-[var(--z3-text-2)]">Resumo: <b>{timerSummary(block)}</b> · preparação {prep}s</p>
        <div className="flex flex-wrap gap-2">
          {live ? (
            <ConfirmButton className="z3-btn z3-btn-primary !min-h-[56px] !px-6 text-base" confirmLabel="Substituir sessão atual e iniciar" onConfirm={() => void start([block], prep, true)}><Zap size={18} /> Iniciar na TV</ConfirmButton>
          ) : (
            <button className="z3-btn z3-btn-primary !min-h-[56px] !px-6 text-base" disabled={busy || !roomId} onClick={() => void start([block], prep)} data-testid="button-quick-start"><Zap size={18} /> Iniciar na TV</button>
          )}
          {canLibrary ? <button className="z3-btn z3-btn-ghost" disabled={saveFavorite.isPending} onClick={() => saveFavorite.mutate()} data-testid="button-favorite-quick"><Star size={15} /> Favoritar</button> : null}
        </div>
        {saveFavorite.isSuccess ? <p className="text-xs text-[var(--z3-cyan-ink)]">Favorito salvo.</p> : null}
      </div>
      {favorites.data?.some((t) => t.kind === 'quick_timer') ? (
        <div className="mt-4 z3-surface p-4">
          <p className="z3-eyebrow">favoritos</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {favorites.data.filter((t) => t.kind === 'quick_timer').map((t) => (
              <button key={t.id} className="z3-btn z3-btn-ghost" disabled={busy || !!live} onClick={() => void start(t.content.blocks, t.content.defaultPrepSec)}><Play size={14} /> {t.name}</button>
            ))}
          </div>
          {live ? <p className="mt-2 text-xs text-[var(--z3-text-3)]">Há uma sessão em andamento: finalize-a na Central de Comando para usar um favorito.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
