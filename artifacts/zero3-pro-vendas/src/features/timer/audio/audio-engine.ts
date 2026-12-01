import type { CueType } from '@workspace/timer-engine';

/**
 * Sons ORIGINAIS sintetizados com Web Audio (sem músicas nem arquivos de terceiros).
 * Agendados em AudioContext.currentTime para precisão de milissegundos.
 * Navegadores bloqueiam áudio até um gesto local: a TV precisa do botão "Ativar som".
 */
export type AudioProfile = 'arena' | 'classic' | 'soft';

interface Tone {
  freq: number;
  dur: number;
  type?: OscillatorType;
  at?: number;
  gain?: number;
  slideTo?: number;
}

const PROFILES: Record<AudioProfile, { base: number; wave: OscillatorType; gain: number }> = {
  arena: { base: 880, wave: 'square', gain: 0.32 },
  classic: { base: 1000, wave: 'sine', gain: 0.45 },
  soft: { base: 660, wave: 'triangle', gain: 0.4 },
};

function tonesFor(type: CueType | 'test' | 'attention', profile: AudioProfile): Tone[] {
  const { base, wave } = PROFILES[profile];
  switch (type) {
    case 'prep_tick':
    case 'final_tick':
    case 'rest_end_tick':
      return [{ freq: base, dur: 0.12, type: wave }];
    case 'go':
      return [{ freq: base * 1.5, dur: 0.75, type: wave, gain: 1.15 }];
    case 'block_start':
      return [{ freq: base * 1.25, dur: 0.18, type: wave }, { freq: base * 1.5, dur: 0.35, type: wave, at: 0.2 }];
    case 'interval':
      return [{ freq: base * 1.33, dur: 0.16, type: wave }, { freq: base * 1.33, dur: 0.16, type: wave, at: 0.22 }];
    case 'rest_start':
      return [{ freq: base, dur: 0.5, type: 'sine', slideTo: base * 0.6 }];
    case 'halfway':
      return [{ freq: base * 0.9, dur: 0.22, type: 'sine' }, { freq: base * 1.2, dur: 0.22, type: 'sine', at: 0.25 }];
    case 'last_minute':
      return [0, 0.2, 0.4].map((at) => ({ freq: base * 1.1, dur: 0.14, type: wave, at }));
    case 'last10':
      return [{ freq: base * 1.2, dur: 0.1, type: wave }, { freq: base * 1.2, dur: 0.1, type: wave, at: 0.14 }];
    case 'block_end':
      return [{ freq: base * 1.5, dur: 0.25, type: wave }, { freq: base, dur: 0.45, type: wave, at: 0.27 }];
    case 'finish':
      return [
        { freq: base, dur: 1.1, type: 'sine', gain: 0.9 },
        { freq: base * 1.26, dur: 1.1, type: 'sine', gain: 0.7 },
        { freq: base * 1.5, dur: 1.1, type: 'sine', gain: 0.7 },
      ];
    case 'attention':
      return [0, 0.18, 0.36, 0.54].map((at, i) => ({ freq: base * (i % 2 ? 1.5 : 1.2), dur: 0.14, type: wave, at }));
    case 'test':
      return [{ freq: base, dur: 0.15, type: wave }, { freq: base * 1.25, dur: 0.15, type: wave, at: 0.2 }, { freq: base * 1.5, dur: 0.4, type: wave, at: 0.4 }];
  }
}

const SPOKEN: Partial<Record<CueType, string>> = {
  go: 'Vai!',
  rest_start: 'Descanso',
  last_minute: 'Último minuto',
  last10: 'Dez segundos',
  halfway: 'Metade do tempo',
  finish: 'Tempo!',
};

export class Zero3Audio {
  private ctx: AudioContext | null = null;
  volume = 0.8;
  profile: AudioProfile = 'arena';
  muted = false;
  voice = false;

  get state(): 'locked' | 'ready' | 'unsupported' {
    if (typeof window === 'undefined' || !(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)) return 'unsupported';
    return this.ctx?.state === 'running' ? 'ready' : 'locked';
  }

  /** Deve ser chamado dentro de um gesto do usuário (clique/toque/OK do controle). */
  async unlock(): Promise<boolean> {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new Ctor();
      }
      if (this.ctx.state !== 'running') await this.ctx.resume();
      return this.ctx.state === 'running';
    } catch {
      return false;
    }
  }

  /** Converte instante absoluto (ms do servidor) em tempo do AudioContext. */
  contextTimeFor(atServerMs: number, serverNowMs: number): number | null {
    if (!this.ctx) return null;
    return this.ctx.currentTime + Math.max(0, (atServerMs - serverNowMs) / 1000);
  }

  play(type: CueType | 'test' | 'attention', when?: number): boolean {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    const start = when ?? this.ctx.currentTime;
    const master = this.ctx.createGain();
    master.gain.value = Math.max(0, Math.min(1, this.volume)) * PROFILES[this.profile].gain;
    master.connect(this.ctx.destination);
    for (const tone of tonesFor(type, this.profile)) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const t0 = start + (tone.at ?? 0);
      osc.type = tone.type ?? 'sine';
      osc.frequency.setValueAtTime(tone.freq, t0);
      if (tone.slideTo) osc.frequency.exponentialRampToValueAtTime(tone.slideTo, t0 + tone.dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(tone.gain ?? 1, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + tone.dur);
      osc.connect(gain).connect(master);
      osc.start(t0);
      osc.stop(t0 + tone.dur + 0.05);
    }
    if (this.voice && type in SPOKEN && 'speechSynthesis' in window) {
      const delayMs = Math.max(0, (start - this.ctx.currentTime) * 1000);
      window.setTimeout(() => {
        const utterance = new SpeechSynthesisUtterance(SPOKEN[type as CueType]);
        utterance.lang = 'pt-BR';
        utterance.volume = this.volume;
        window.speechSynthesis.speak(utterance);
      }, delayMs + 150);
    }
    return true;
  }
}

export const sharedAudio = new Zero3Audio();
