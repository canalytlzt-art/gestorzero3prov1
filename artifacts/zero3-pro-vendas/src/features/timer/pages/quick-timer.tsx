import { useLocation } from 'wouter';
import { Monitor } from 'lucide-react';
import { useTimer } from '../context';
import { useRoom } from '../live/use-room';
import { useCoachRoom } from '../live/use-coach-room';
import { QuickTimerPanel } from '../components/quick-timer-panel';
import { PageHeader } from '../components/ui';

export function QuickTimerPage() {
  const { base } = useTimer();
  const [, setLocation] = useLocation();
  const { roomId, rooms, choose } = useCoachRoom();
  const { room, send } = useRoom(roomId);
  return (
    <div className="mx-auto max-w-[820px]">
      <PageHeader eyebrow="sem cadastrar aula" title="Cronômetro rápido">Escolha, ajuste o tempo e inicie. Vale só para a sala selecionada; nada é salvo na biblioteca, a menos que você favorite.</PageHeader>
      {rooms.length > 1 ? (
        <label className="mb-3 flex items-center gap-2 text-sm font-semibold"><Monitor size={15} /> Sala
          <select className="z3-input !w-auto" value={roomId ?? ''} onChange={(e) => choose(e.target.value)} data-testid="select-room">{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        </label>
      ) : null}
      <div className="z3-surface p-4">
        <QuickTimerPanel room={room} send={send} roomReady={!!roomId} onStarted={() => setLocation(`${base}/comando`)} />
      </div>
    </div>
  );
}
