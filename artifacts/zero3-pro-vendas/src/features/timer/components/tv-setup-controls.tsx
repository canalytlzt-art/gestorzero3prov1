import { useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';

/** Teste de vídeo e som (pareamento e TV pareada): carrega o player sob demanda. */
export function VideoSoundTest({ videoId, unlockSound, onResult, compact = false }: { videoId: string | null; unlockSound: () => Promise<boolean>; onResult?: (text: string) => void; compact?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className={compact ? 'flex flex-row-reverse items-center gap-[0.8vw]' : 'flex flex-col items-center gap-2'} data-testid="video-sound-test">
      <button
        className={compact ? 'whitespace-nowrap rounded-lg border border-white/30 px-[1.1vw] py-[0.8vh] text-[min(1.9vh,1.15vw)] tv-portrait:px-[2.4vw] tv-portrait:text-[min(1.8vh,2.8vw)] font-bold text-white hover:bg-white/10' : 'rounded-lg border border-white/30 px-[1.4vw] py-[1vh] text-[min(2vh,1.3vw)] font-bold text-white hover:bg-white/10'}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setResult('Testando…');
          const soundOk = await unlockSound().catch(() => false);
          const { testVideoAndSound } = await import('./campaign-overlay');
          const text = await testVideoAndSound(host.current!, videoId, soundOk);
          setResult(text);
          onResult?.(text);
          setBusy(false);
        }}
        data-testid="button-test-video"
      >
        Testar vídeo e som
      </button>
      {result ? (
        <p className={compact ? 'max-w-[34vw] truncate text-right text-[min(1.6vh,1vw)] text-white/75 tv-portrait:max-w-[50vw] tv-portrait:text-[min(1.6vh,2.4vw)]' : 'max-w-[60vw] text-center text-[min(1.8vh,1.2vw)] text-white/80'} title={result} data-testid="video-test-result">{result}</p>
      ) : null}
      <div ref={host} className="pointer-events-none fixed -left-[9999px] top-0 h-[180px] w-[320px]" aria-hidden />
    </div>
  );
}

export interface TvSetupControlsProps {
  onUnlock: () => void | Promise<void>;
  videoId: string | null;
  unlockSound: () => Promise<boolean>;
  onTestResult?: (text: string) => void;
}

/**
 * Botões de preparação da TV ("Ativar som e tela cheia" e "Testar vídeo e som"), até o som ser liberado.
 * Ficam numa faixa própria logo abaixo do cabeçalho do palco (TvStage.headerActions): nunca cobrem o painel de
 * tempo, o rótulo "Horário de Brasília" nem a coluna de avisos, em qualquer resolução.
 */
export function TvSetupControls({ onUnlock, videoId, unlockSound, onTestResult }: TvSetupControlsProps) {
  return (
    <div className="flex shrink-0 items-center gap-[0.8vw]" data-testid="tv-setup-controls">
      <button
        className="flex items-center gap-[0.5vw] whitespace-nowrap rounded-lg bg-[var(--z3-cyan)] px-[1.1vw] py-[0.8vh] text-[min(1.9vh,1.15vw)] tv-portrait:px-[2.4vw] tv-portrait:text-[min(1.8vh,2.8vw)] font-extrabold text-[var(--z3-graphite)]"
        onClick={() => void onUnlock()}
        data-testid="button-unlock-audio"
        autoFocus
      >
        <Volume2 className="h-[min(2.2vh,1.3vw)] w-[min(2.2vh,1.3vw)]" aria-hidden /> Ativar som e tela cheia
      </button>
      <VideoSoundTest compact videoId={videoId} unlockSound={unlockSound} onResult={onTestResult} />
    </div>
  );
}
