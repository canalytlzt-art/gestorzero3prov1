import { useEffect, useRef, useState } from 'react';
import { CueDeduper, dueCues, type RoomState } from '@workspace/timer-engine';
import type { ServerClock } from '../live/use-room';
import { sharedAudio } from './audio-engine';

const LOOKAHEAD_MS = 350;
const STALE_ONESHOT_MS = 10_000;

/**
 * Agenda os avisos sonoros no dispositivo principal de áudio.
 * - Lookahead curto, sempre a partir de "agora": avisos antigos nunca tocam após reconexão.
 * - Deduplicação por chave (persistida na sessionStorage para sobreviver a recarga da página).
 */
export function useCuePlayer(room: RoomState | null, clock: ServerClock, enabled: boolean) {
  const deduper = useRef(new CueDeduper());
  const [audioState, setAudioState] = useState(sharedAudio.state);
  const lastFlashRef = useRef<{ type: string; at: number } | null>(null);
  const [flash, setFlash] = useState<{ type: string; at: number } | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('z3-cues');
      if (raw) deduper.current.import(JSON.parse(raw) as string[]);
    } catch {
      // sem sessionStorage
    }
  }, []);

  useEffect(() => {
    sharedAudio.muted = room?.audio.muted ?? false;
    sharedAudio.volume = room?.audio.volume ?? 0.8;
    sharedAudio.profile = room?.audio.profile ?? 'arena';
    sharedAudio.voice = room?.audio.voice ?? false;
  }, [room?.audio]);

  useEffect(() => {
    if (!enabled) return;
    const tick = () => {
      setAudioState(sharedAudio.state);
      const current = roomRef.current;
      const now = clock.now();
      const session = current?.session;
      if (session && session.clock.status === 'running') {
        const cues = dueCues(session.timeline, session.clock, now - 120, now + LOOKAHEAD_MS, session.id);
        for (const cue of cues) {
          if (!deduper.current.claim(cue.key)) continue;
          const when = sharedAudio.contextTimeFor(cue.atMs, now) ?? undefined;
          sharedAudio.play(cue.type, when);
          if (['go', 'last10', 'finish', 'rest_start', 'block_end', 'last_minute'].includes(cue.type)) {
            lastFlashRef.current = { type: cue.type, at: cue.atMs };
            window.setTimeout(() => setFlash(lastFlashRef.current), Math.max(0, cue.atMs - now));
          }
        }
        try {
          sessionStorage.setItem('z3-cues', JSON.stringify(deduper.current.export().slice(-200)));
        } catch {
          // ignora
        }
      }
      const shot = current?.oneShot;
      if (shot && now - shot.at < STALE_ONESHOT_MS && deduper.current.claim(`oneshot:${shot.id}`)) {
        sharedAudio.play(shot.kind === 'audio_test' ? 'test' : 'attention');
        setFlash({ type: shot.kind, at: shot.at });
      }
    };
    const id = window.setInterval(tick, 100);
    tick();
    return () => window.clearInterval(id);
  }, [enabled, clock]);

  return {
    audioState,
    flash,
    unlock: async () => {
      const ok = await sharedAudio.unlock();
      setAudioState(sharedAudio.state);
      return ok;
    },
  };
}

/** Mantém a tela ligada quando suportado; trata perda de permissão (aba oculta) reativando. */
export function useWakeLock(active: boolean) {
  const [state, setState] = useState<'unsupported' | 'idle' | 'active' | 'error'>(
    typeof navigator !== 'undefined' && 'wakeLock' in navigator ? 'idle' : 'unsupported',
  );
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let sentinel: { release(): Promise<void>; addEventListener(type: 'release', cb: () => void): void } | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        sentinel = await (navigator as unknown as { wakeLock: { request(type: 'screen'): Promise<typeof sentinel> } }).wakeLock.request('screen');
        if (cancelled) {
          await sentinel?.release();
          return;
        }
        setState('active');
        sentinel?.addEventListener('release', () => !cancelled && setState('idle'));
      } catch {
        setState('error');
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void request();
    };
    void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => undefined);
    };
  }, [active]);
  return state;
}
