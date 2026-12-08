import { useEffect, useState } from 'react';
import { useTimerMe } from '../context';

const KEY = 'zero3-coach-room';
const read = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/** Sala escolhida pelo coach (lembrada neste aparelho). Comandos valem SOMENTE para a sala selecionada. */
export function useCoachRoom(preferred?: string | null) {
  const me = useTimerMe();
  // Coach: só as salas da aula dele hoje (o servidor recusa as demais).
  const rooms = me.data?.controlRooms ?? me.data?.rooms ?? [];
  const [roomId, setRoomId] = useState<string | null>(() => preferred ?? read());
  useEffect(() => {
    if (!rooms.length) return;
    if (!roomId || !rooms.some((r) => r.id === roomId)) setRoomId(rooms[0].id);
  }, [rooms, roomId]);
  const choose = (id: string) => {
    setRoomId(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {
      // armazenamento bloqueado: vale só nesta aba
    }
  };
  const valid = rooms.some((r) => r.id === roomId) ? roomId : rooms[0]?.id ?? null;
  return { roomId: valid, rooms, choose, ready: me.isSuccess };
}
