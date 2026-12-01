import { useEffect, useState } from 'react';

/**
 * Integração ABSTRATA de música (somente exibição de "tocando agora").
 * Totalmente independente do cronômetro: falhas aqui nunca afetam a aula.
 *
 * Não há integração real nesta versão. O Spotify proíbe uso comercial/público e a exibição
 * de metadados para estabelecimentos (ver docs/timer/MUSICA.md). Um provedor licenciado
 * para uso comercial (ex.: Soundtrack) exigiria contrato, credenciais e o adaptador abaixo.
 */
export interface MusicSnapshot {
  providerId: string;
  providerLabel: string;
  state: 'disconnected' | 'idle' | 'playing' | 'paused' | 'error';
  track?: string;
  artist?: string;
  progress?: number; // 0..1
  device?: string;
  /** true = dados fictícios de prévia (sempre sinalizados na tela). */
  demo: boolean;
}

export interface MusicProvider {
  id: string;
  label: string;
  subscribe(callback: (snapshot: MusicSnapshot) => void): () => void;
}

export const noMusicProvider: MusicProvider = {
  id: 'none',
  label: 'Música',
  subscribe(callback) {
    callback({ providerId: 'none', providerLabel: 'Música', state: 'disconnected', demo: false });
    return () => undefined;
  },
};

const DEMO_TRACKS = [
  { track: 'Faixa de demonstração A', artist: 'Artista fictício' },
  { track: 'Faixa de demonstração B', artist: 'Artista fictício' },
];

/** Provedor de prévia com dados fictícios claramente identificados. */
export const demoMusicProvider: MusicProvider = {
  id: 'demo',
  label: 'Música (prévia)',
  subscribe(callback) {
    let i = 0;
    const emit = () => callback({ providerId: 'demo', providerLabel: 'Música (prévia)', state: 'playing', ...DEMO_TRACKS[i % DEMO_TRACKS.length], progress: 0.4, device: 'Som da sala', demo: true });
    emit();
    const id = window.setInterval(() => {
      i += 1;
      emit();
    }, 45_000);
    return () => window.clearInterval(id);
  },
};

export function useMusic(provider: MusicProvider, enabled: boolean): MusicSnapshot | null {
  const [snapshot, setSnapshot] = useState<MusicSnapshot | null>(null);
  useEffect(() => {
    if (!enabled) {
      setSnapshot(null);
      return;
    }
    try {
      return provider.subscribe(setSnapshot);
    } catch {
      setSnapshot({ providerId: provider.id, providerLabel: provider.label, state: 'error', demo: false });
      return undefined;
    }
  }, [provider, enabled]);
  return snapshot;
}
