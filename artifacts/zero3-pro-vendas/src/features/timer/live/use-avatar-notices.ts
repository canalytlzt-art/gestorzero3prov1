import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { type AvatarNotice, type ClockPosition, type Occurrence, avatarQueue, deliveryKey, occurrencesBetween, targetsDevice } from '@workspace/timer-engine';
import { useTimer } from '../context';

export interface ActiveAvatarNotice {
  notice: AvatarNotice;
  occurrence: Occurrence;
  key: string;
  startedMs: number;
  untilMs: number;
}

const storeKey = (target: string) => `z3.avatars.displayed.${target}`;
function readLocal(target: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(storeKey(target)) ?? '[]') as string[];
  } catch {
    return [];
  }
}
function writeLocal(target: string, keys: Set<string>) {
  try {
    localStorage.setItem(storeKey(target), JSON.stringify([...keys].slice(-200)));
  } catch {
    // armazenamento indisponível: o servidor continua deduplicando
  }
}

/**
 * Fila de avisos com avatares da TV. Desligada pela flag do servidor (nenhuma requisição extra além
 * da consulta a cada 15 s). Um aviso por vez; janela pela fase da aula; avisos comuns esperam a
 * contagem crítica. "Exibido" é confirmado pela TV só depois de o aviso estar na tela.
 * O cronômetro nunca depende deste hook.
 */
export function useAvatarNotices(roomParam: string | undefined, roomId: string | null, pos: ClockPosition | null, nowMs: number, blocked: boolean) {
  const { backend } = useTimer();
  const q = useQuery({
    queryKey: ['timer', backend.kind, 'display-avatar-notices', roomParam ?? '', roomId ?? ''],
    queryFn: () => backend.displayAvatarNotices(roomParam ?? roomId ?? undefined),
    enabled: !!roomId,
    refetchInterval: 15_000,
    retry: 1,
  });
  const data = q.data?.enabled ? q.data : null;
  const target = data?.target ?? null;
  const [active, setActive] = useState<ActiveAvatarNotice | null>(null);
  const activeRef = useRef<ActiveAvatarNotice | null>(null);
  activeRef.current = active;
  const displayed = useRef(new Set<string>());
  const expired = useRef(new Set<string>());

  useEffect(() => {
    if (!target) return;
    for (const k of readLocal(target)) displayed.current.add(k);
  }, [target]);
  useEffect(() => {
    for (const k of data?.displayed ?? []) displayed.current.add(k);
  }, [data?.displayed]);

  const log = useCallback((noticeId: string, occurrenceKey: string, event: 'displayed' | 'expired' | 'failed', detail?: string | null) => {
    void backend.logAvatarNotice(roomParam ?? roomId ?? undefined, { noticeId, occurrenceKey, event, detail: detail ?? null }).catch(() => undefined);
  }, [backend, roomParam, roomId]);

  /** Chamado pelo overlay quando o aviso já está pintado na tela. */
  const confirmShown = useCallback((a: ActiveAvatarNotice, detail?: string | null) => {
    log(a.notice.id, a.occurrence.occurrenceKey, 'displayed', detail);
  }, [log]);
  const reportFailure = useCallback((a: ActiveAvatarNotice, detail: string) => log(a.notice.id, a.occurrence.occurrenceKey, 'failed', detail), [log]);

  const tick = Math.floor(nowMs / 500);
  useEffect(() => {
    // Flag desligada ou aviso removido do feed (pausado/encerrado): sai da tela.
    const cur = activeRef.current;
    if (!data || !roomId || !target) {
      if (cur) setActive(null);
      return;
    }
    if (cur) {
      const live = data.notices.some((n) => n.id === cur.notice.id) || data.sends.some((o) => o.occurrenceKey === cur.occurrence.occurrenceKey);
      if (!live || nowMs >= cur.untilMs) setActive(null);
      return;
    }
    // Ocorrências que venceram sem entrar na tela (aula ocupada, TV atrasada): registro "expirado", uma vez.
    for (const n of data.notices) {
      for (const o of occurrencesBetween(n, nowMs - 15 * 60_000, nowMs)) {
        const key = deliveryKey(n.id, o.occurrenceKey, target);
        if (o.expiresMs <= nowMs && o.expiresMs > nowMs - 60_000 && !displayed.current.has(key) && !expired.current.has(key) && targetsDevice(n, roomId, target)) {
          expired.current.add(key);
          log(n.id, o.occurrenceKey, 'expired', 'Janela de exibição passou sem espaço na TV');
        }
      }
    }
    if (blocked) return; // campanha de imagem/vídeo na tela: espera
    const next = avatarQueue(data.notices, data.sends, { roomId, deviceId: target, target, nowMs, pos, displayed: displayed.current, limit: 5 })[0];
    if (!next) return;
    displayed.current.add(next.key);
    writeLocal(target, displayed.current);
    setActive({ notice: next.notice, occurrence: next.occurrence, key: next.key, startedMs: nowMs, untilMs: nowMs + next.notice.durationSec * 1000 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, data, roomId, target, blocked, pos?.phase, pos?.segmentIndex]);

  return { active, confirmShown, reportFailure, enabled: !!data };
}
