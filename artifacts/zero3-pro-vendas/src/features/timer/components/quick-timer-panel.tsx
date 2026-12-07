import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListOrdered, Play, Star, Timer, Zap } from 'lucide-react';
import { type Block, type ProgramContent, type RoomState, type TimerFormat, blockSchema, programContentSchema } from '@workspace/timer-engine';
import type { UseRoomResult } from '../live/use-room';
import { timerKeys, useCan, useTimer } from '../context';
import { TimerConfigEditor, defaultTimer } from './block-editor';
import { timerSummary } from './block-view';
import { ClassPlanner } from './class-planner';
import { ConfirmButton, ErrorNote, Field } from './ui';

/** Menu simples do Cronômetro Rápido. "Rounds" = rounds com contagem (For Time por rounds). */
const MENU: Array<{ id: string; label: string; format: TimerFormat; hint: string }> = [
  { id: 'countdown', label: 'Contagem simples', format: 'countdown', hint: 'Regressivo com a duração escolhida' },
  { id: 'amrap', label: 'AMRAP', format: 'amrap', hint: 'Máximo de rounds no tempo' },
  { id: 'for_time', label: 'For Time', format: 'for_time', hint: 'Progressivo com time cap' },
  { id: 'emom', label: 'EMOM', format: 'emom', hint: 'A cada minuto' },
  { id: 'rounds', label: 'Rounds', format: 'rounds_for_time', hint: 'N rounds com time cap' },
];

const quickBlock = (format: TimerFormat, name: string, timer = defaultTimer(format)): Block =>
  blockSchema.parse({ id: crypto.randomUUID(), category: 'wod', name, timer });

const isLive = (room: RoomState | null) => !!room?.session && (room.session.clock.status === 'running' || room.session.clock.status === 'paused');

/**
 * Cronômetro Rápido: assume a TV só NESTA sala. Se uma aula estiver em andamento, ela é pausada
 * e guardada no ponto exato (nada é perdido); ao terminar o coach escolhe retomar ou ir para a Tela Livre.
 */
export function QuickTimerPanel({ room, send, roomReady, onStarted }: { room: RoomState | null; send: UseRoomResult['send']; roomReady: boolean; onStarted?: () => void }) {
  const { backend } = useTimer();
  const qc = useQueryClient();
  const canLibrary = useCan('library.use');
  const [menu, setMenu] = useState('countdown');
  const [block, setBlock] = useState<Block>(() => quickBlock('countdown', 'Contagem', { format: 'countdown', durationSec: 10 * 60 }));
  const [prep, setPrep] = useState(10);
  const [multi, setMulti] = useState<ProgramContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const favorites = useQuery({ queryKey: timerKeys.templates(backend.kind), queryFn: () => backend.listTemplates(), enabled: canLibrary });
  const saveFavorite = useMutation({
    mutationFn: () => backend.saveTemplate({ name: multi ? 'Etapas rápidas' : timerSummary(block), category: 'quick', description: 'Favorito de cronômetro', content: multi ?? programContentSchema.parse({ blocks: [block], defaultPrepSec: prep }), favorite: true, kind: 'quick_timer' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: timerKeys.templates(backend.kind) }),
  });
  const live = isLive(room);
  const liveClass = live && room?.session?.kind === 'class';
  const liveQuick = live && room?.session?.kind === 'quick';
  const blockedByStash = liveClass && !!room?.suspended;

  const pick = (id: string) => {
    const item = MENU.find((m) => m.id === id)!;
    setMenu(id);
    setMulti(null);
    setBlock(quickBlock(item.format, item.label));
  };
  const sixty = () => {
    setMenu('countdown');
    setMulti(null);
    setBlock(quickBlock('countdown', '60 minutos', { format: 'countdown', durationSec: 60 * 60 }));
  };

  const start = async (blocks: Block[], prepSec: number) => {
    setBusy(true);
    setError(null);
    const title = blocks.length > 1 ? 'Cronômetro rápido' : blocks[0]?.name || 'Cronômetro rápido';
    const load = await send({ type: 'session.loadQuick', title, blocks, defaultPrepSec: prepSec, force: false, suspend: !!liveClass }, { label: liveClass ? 'Guardar aula e carregar cronômetro' : 'Carregar cronômetro' });
    if (!load.ok) {
      setBusy(false);
      setError(load.message ?? 'Não foi possível carregar.');
      return;
    }
    const started = await send({ type: 'clock', action: 'start' }, { label: 'Iniciar' });
    setBusy(false);
    if (!started.ok) setError(started.message ?? 'Não foi possível iniciar.');
    else onStarted?.();
  };
  const startCurrent = () => void start(multi ? multi.blocks : [block], multi ? multi.defaultPrepSec : prep);

  return (
    <div className="space-y-4" data-testid="quick-timer-panel">
      {error ? <ErrorNote error={new Error(error)} /> : null}
      {liveClass ? (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="quick-class-live">
          A aula <b>{room?.session?.title}</b> está em andamento nesta sala. Ao iniciar, ela será <b>pausada e guardada no ponto atual</b>; depois você escolhe retomar a aula ou ir para a Tela Livre.
          {blockedByStash ? ' Já existe uma aula guardada: retome-a ou descarte-a antes.' : ''}
        </p>
      ) : null}
      {liveQuick ? <p className="rounded-xl bg-[var(--z3-surface-2)] p-3 text-sm">Já há um cronômetro rápido rodando nesta sala. Encerre-o antes de iniciar outro.</p> : null}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de cronômetro">
        {MENU.map((m) => (
          <button key={m.id} role="radio" aria-checked={!multi && menu === m.id} className={`z3-btn !min-h-12 ${!multi && menu === m.id ? 'z3-btn-primary' : 'z3-btn-ghost'}`} onClick={() => pick(m.id)} title={m.hint} data-testid={`quick-menu-${m.id}`}>{m.label}</button>
        ))}
        <button className="z3-btn z3-btn-dark !min-h-12" onClick={sixty} data-testid="quick-60"><Timer size={16} /> Só 60 minutos</button>
        <button className={`z3-btn !min-h-12 ${multi ? 'z3-btn-primary' : 'z3-btn-ghost'}`} aria-pressed={!!multi} onClick={() => setMulti(multi ? null : programContentSchema.parse({ blocks: [block], defaultPrepSec: prep, classDurationMin: 60 }))} data-testid="quick-configure-steps"><ListOrdered size={16} /> Configurar etapas</button>
      </div>
      {multi ? (
        <ClassPlanner value={multi} onChange={setMulti} />
      ) : (
        <>
          <TimerConfigEditor timer={block.timer} onChange={(timer) => setBlock({ ...block, timer })} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Largada (s)" hint="Contagem antes de começar (padrão 10 s)."><input type="number" min={0} max={120} className="z3-input" value={prep} onChange={(e) => setPrep(Math.min(120, Math.max(0, Number(e.target.value) || 0)))} data-testid="quick-prep" /></Field>
            <Field label="Nome na TV"><input className="z3-input" value={block.name} maxLength={80} onChange={(e) => setBlock({ ...block, name: e.target.value })} /></Field>
            <Field label="Som"><select className="z3-input" value={room?.audio.profile ?? 'arena'} onChange={(e) => void send({ type: 'audio.set', patch: { profile: e.target.value as 'arena' | 'classic' | 'soft' } }, { label: 'Perfil sonoro' })}><option value="arena">Arena</option><option value="classic">Clássico</option><option value="soft">Suave</option></select></Field>
          </div>
          <p className="text-sm text-[var(--z3-text-2)]">Na TV: <b>{block.name || 'Cronômetro'}</b> · {timerSummary(block)} · largada {prep}s</p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {liveClass ? (
          <ConfirmButton className="z3-btn z3-btn-primary !min-h-[56px] !px-6 text-base" disabled={busy || blockedByStash} confirmLabel="Pausar a aula e iniciar o cronômetro" onConfirm={startCurrent} testId="button-quick-start"><Zap size={18} /> Iniciar na TV desta sala</ConfirmButton>
        ) : (
          <button className="z3-btn z3-btn-primary !min-h-[56px] !px-6 text-base" disabled={busy || !roomReady || !!liveQuick || (!!multi && !multi.blocks.length)} onClick={startCurrent} data-testid="button-quick-start"><Zap size={18} /> Iniciar na TV desta sala</button>
        )}
        {canLibrary ? <button className="z3-btn z3-btn-ghost" disabled={saveFavorite.isPending} onClick={() => saveFavorite.mutate()} data-testid="button-favorite-quick"><Star size={15} /> Favoritar</button> : null}
      </div>
      {saveFavorite.isSuccess ? <p className="text-xs text-[var(--z3-cyan-ink)]">Favorito salvo.</p> : null}
      {favorites.data?.some((t) => t.kind === 'quick_timer') ? (
        <div className="z3-surface p-3">
          <p className="z3-eyebrow">favoritos</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {favorites.data.filter((t) => t.kind === 'quick_timer').map((t) => (
              <button key={t.id} className="z3-btn z3-btn-ghost" disabled={busy || !!liveQuick || blockedByStash} onClick={() => void start(t.content.blocks, t.content.defaultPrepSec)}><Play size={14} /> {t.name}</button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
