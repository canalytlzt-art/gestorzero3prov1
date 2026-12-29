import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { type Campaign, type CampaignLogEvent, type ClockPosition, campaignAllowedNow, campaignQueue, campaignWindow, playKey, plannedEndMs } from '@workspace/timer-engine';
import { useTimer } from '../context';

export interface ActiveCampaign {
  campaign: Campaign;
  startedMs: number;
}

const storeKey = (roomId: string) => `z3.v16.campaigns.played.${roomId}`;
function readPlayed(roomId: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(storeKey(roomId)) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/**
 * Fila de campanhas da TV (V1.6). Determinística: mesma ordem em qualquer TV da sala; uma exibição
 * iniciada é registrada no servidor e neste aparelho e não se repete após reconexão. Cancelar no
 * Gestor remove na próxima consulta (10 s). O cronômetro nunca é pausado por uma campanha.
 */
export function useCampaigns(roomParam: string | undefined, roomId: string | null, pos: ClockPosition | null, nowMs: number) {
  const { backend } = useTimer();
  const q = useQuery({
    queryKey: ['timer', backend.kind, 'display-campaigns', roomParam ?? '', roomId ?? ''],
    queryFn: () => backend.displayCampaigns(roomParam ?? roomId ?? undefined),
    enabled: !!roomId,
    refetchInterval: 10_000,
  });
  const [active, setActive] = useState<ActiveCampaign | null>(null);
  const playedRef = useRef<Set<string>>(new Set());
  const activeRef = useRef<ActiveCampaign | null>(null);
  activeRef.current = active;

  useEffect(() => {
    if (!roomId) return;
    for (const k of readPlayed(roomId)) playedRef.current.add(k);
  }, [roomId]);
  useEffect(() => {
    for (const k of q.data?.played ?? []) playedRef.current.add(k);
  }, [q.data?.played]);

  const log = useCallback((campaignId: string, event: CampaignLogEvent, detail?: string | null) => {
    void backend.logCampaign(roomParam ?? roomId ?? undefined, { campaignId, event, detail: detail ?? null }).catch(() => undefined);
  }, [backend, roomParam, roomId]);

  const finish = useCallback((event: CampaignLogEvent, detail?: string | null) => {
    const cur = activeRef.current;
    if (!cur) return;
    log(cur.campaign.id, event, detail);
    activeRef.current = null;
    setActive(null);
  }, [log]);

  const campaigns = q.data?.campaigns;
  // Pré-carrega as imagens da fila (exibição sem tela vazia).
  useEffect(() => {
    for (const c of campaigns ?? []) if (c.kind === 'image' && c.imageDataUrl) new Image().src = c.imageDataUrl;
  }, [campaigns]);

  const tick = Math.floor(nowMs / 500);
  useEffect(() => {
    if (!roomId || !campaigns) return;
    const now = nowMs;
    const cur = activeRef.current;
    if (cur) {
      const live = campaigns.find((c) => c.id === cur.campaign.id);
      if (!live) return finish('cancelled', 'Cancelada no Gestor durante a exibição');
      if (now >= campaignWindow(live).endMs) return finish('cut_by_window', 'Fim da janela');
      // Imagem e Instagram: sempre pelo tempo escolhido; vídeo com duração definida também (repete até
      // acabar). Vídeo "até o fim" encerra quando o player avisa que terminou.
      if ((live.kind === 'image' || live.kind === 'instagram' || live.durationSec) && now >= plannedEndMs(live, cur.startedMs)) return finish('end', live.kind === 'image' ? null : 'Duração definida atingida');
      if (!campaignAllowedNow(live, pos)) return finish('end', 'Interrompida: treino em andamento');
      return;
    }
    const next = campaignQueue(campaigns, roomId, now, playedRef.current).find((c) => campaignAllowedNow(c, pos));
    if (!next) return;
    const key = playKey(next.id, roomId);
    playedRef.current.add(key);
    try {
      localStorage.setItem(storeKey(roomId), JSON.stringify([...playedRef.current].slice(-200)));
    } catch {
      // armazenamento cheio/indisponível: o registro do servidor continua valendo
    }
    log(next.id, 'start');
    const started = { campaign: next, startedMs: now };
    activeRef.current = started;
    setActive(started);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, campaigns, roomId, pos?.phase, pos?.segmentIndex]);

  // Vídeo para o "Testar vídeo e som": o primeiro vídeo cadastrado para hoje nesta sala.
  const videoId = campaigns?.find((c) => c.kind === 'youtube' && c.youtubeId)?.youtubeId ?? null;
  return useMemo(() => ({ active, finish, log, loaded: !!q.data, videoId }), [active, finish, log, q.data, videoId]);
}
