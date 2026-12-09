import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type AvatarNotice, type CastMember, type GestureId, type Outfit, type Pose, AVATAR_LABELS, AVATAR_NOTICE_TYPE_LABELS, resolveFrame } from '@workspace/timer-engine';
import '@/styles/avatar-notices.css';

/**
 * Aviso com avatares na TV (fallback 2D: quadros recortados das pranchas aprovadas).
 * - Faixa inferior à esquerda; o cronômetro (à direita) nunca é coberto.
 * - Só CSS (sem WebGL, sem loop de render): animações pausam com a aba oculta e somem com
 *   "reduzir movimento". Nunca espelha (logo, tênis e tatuagem ficam no lado certo).
 * - Quadro ausente: o avatar sai e fica só o texto. Texto sempre como texto (nunca HTML).
 * - Tela estreita demais para os slots seguros: só texto.
 */
const ENTER_STAND_MS = 300;
const ENTER_SEAT_MS = 420;
const EXIT_MS = 280;
const PARTNER_DELAY_MS = 220;

const REACTION: Record<GestureId, string> = {
  alert_attention: 'z3av-react-alert',
  wave: 'z3av-react-wave',
  point_side: 'z3av-react-point',
  point_down_seat: 'z3av-react-point-down',
  celebrate: 'z3av-react-celebrate',
  look_partner: 'z3av-react-look',
  nod: 'z3av-react-nod',
  idle: '',
};

/** Um passo da coreografia: quadro (mesmo figurino) + reação, a partir de `at` ms depois da entrada. */
interface Beat { pose: Pose; gesture: GestureId; at: number }

/**
 * Coreografia 2D por troca de quadros recortados (não é rig 3D). Sempre no mesmo figurino:
 * camiseta = em pé (atenção, aceno, aponta o aviso); moletom = sentado no aviso (aponta para baixo)
 * e levanta para comemorar no fim. Em dupla, o segundo reage ao primeiro (olha, responde, bate o punho).
 */
export function choreography(member: CastMember, durationMs: number, duo: boolean, second: boolean): Beat[] {
  const total = Number.isFinite(durationMs) ? durationMs : 9000;
  const end = Math.max(1800, total - EXIT_MS - 1100); // despedida no último ~1 s
  const outfit: Outfit = member.outfit;
  const first: Beat = { pose: member.pose, gesture: member.gestureId, at: 0 };
  if (outfit === 'tee') {
    const beats: Beat[] = [first];
    beats.push({ pose: 'stand', gesture: second && duo ? 'look_partner' : 'wave', at: 500 });
    // Nunca espelha: o quadro "aponta para o lado" aponta para a direita, então só o da esquerda aponta o aviso.
    beats.push({ pose: 'stand', gesture: member.slot === 'left' ? 'point_side' : 'nod', at: 1900 });
    beats.push({ pose: 'stand', gesture: duo ? 'nod' : 'alert_attention', at: 3300 });
    beats.push({ pose: 'stand', gesture: 'wave', at: end });
    return beats.filter((b, i) => i === 0 || b.at < total - EXIT_MS);
  }
  // moletom
  if (member.pose === 'stand') {
    return [first, { pose: 'stand', gesture: 'celebrate', at: 400 }, { pose: 'stand', gesture: 'celebrate', at: end }];
  }
  const beats: Beat[] = [first];
  beats.push({ pose: 'seated', gesture: 'point_down_seat', at: 900 });
  beats.push({ pose: 'seated', gesture: second && duo ? 'look_partner' : 'idle', at: 2600 });
  beats.push({ pose: 'stand', gesture: 'celebrate', at: end }); // levanta e comemora no fim
  return beats.filter((b, i) => i === 0 || b.at < total - EXIT_MS);
}

function Actor({ member, index, exiting, partnerSide, durationMs, duo, motion, onMissing }: { member: CastMember; index: number; exiting: boolean; partnerSide: 'left' | 'right' | null; durationMs: number; duo: boolean; motion: boolean; onMissing: () => void }) {
  const beats = motion ? choreography(member, durationMs, duo, index > 0) : [{ pose: member.pose, gesture: member.gestureId, at: 0 }];
  const [step, setStep] = useState(0);
  const [missing, setMissing] = useState(false);
  const delay = index * PARTNER_DELAY_MS;
  useEffect(() => {
    if (beats.length < 2) return;
    const enter = member.pose === 'seated' ? ENTER_SEAT_MS : ENTER_STAND_MS;
    const timers = beats.slice(1).map((b, i) => window.setTimeout(() => setStep(i + 1), delay + enter + b.at));
    return () => timers.forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member.avatarId, member.outfit, member.pose, member.gestureId, durationMs, duo, motion]);
  const frames = beats.map((b) => resolveFrame(member.avatarId, member.outfit, b.pose, b.gesture));
  const current = frames[Math.min(step, frames.length - 1)];
  if (missing || !current.frame) return null;
  const beat = beats[Math.min(step, beats.length - 1)];
  // Quadros distintos da coreografia ficam empilhados (pré-carregados) e trocam por opacidade.
  const files = [...new Set(frames.map((r) => r.frame?.file).filter((x): x is string => !!x))];
  const seated = current.frame.pose === 'seated';
  const firstSeated = frames[0].frame?.pose === 'seated';
  const look = beat.gesture === 'look_partner' && partnerSide ? (partnerSide === 'right' ? 'z3av-look-right' : 'z3av-look-left') : '';
  const entrance = firstSeated ? 'z3av-enter-drop' : member.slot === 'left' ? 'z3av-enter-roll-left' : 'z3av-enter-roll-right';
  return (
    <div
      className={`z3av-actor ${firstSeated ? 'z3av-seated' : 'z3av-stand'} ${seated ? '' : 'z3av-up'} ${motion ? entrance : ''} z3av-slot-${member.slot} ${exiting ? 'z3av-exit' : ''}`}
      style={{ ['--z3av-delay' as string]: `${delay}ms`, ['--z3av-enter' as string]: `${firstSeated ? ENTER_SEAT_MS : ENTER_STAND_MS}ms`, ['--z3av-exit' as string]: `${EXIT_MS}ms` }}
      data-testid={`avatar-actor-${member.avatarId}`}
      data-frame={current.frame.file}
      data-gesture={beat.gesture}
      data-step={step}
      data-exact={current.exact ? '1' : '0'}
    >
      <div key={step} className={`z3av-react ${step === 0 ? 'z3av-react-first' : ''} ${REACTION[beat.gesture]} ${look}`}>
        <div className="z3av-idle">
          {files.map((file) => (
            <img
              key={file}
              className={file === current.frame!.file ? 'z3av-on' : 'z3av-off'}
              src={`${import.meta.env.BASE_URL}avatars/${file}`}
              alt={file === current.frame!.file ? AVATAR_LABELS[member.avatarId] : ''}
              aria-hidden={file === current.frame!.file ? undefined : true}
              draggable={false}
              decoding="async"
              onError={() => { setMissing(true); onMissing(); }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export interface AvatarOverlayProps {
  notice: Pick<AvatarNotice, 'id' | 'title' | 'text' | 'type' | 'priority' | 'cast' | 'castMode'>;
  /** Milissegundos totais na tela (a saída começa EXIT_MS antes). Infinity na prévia. */
  durationMs: number;
  preview?: boolean;
  /** Aviso pintado na tela (confirmação de render para o registro "exibido"). */
  onShown?: (detail: string | null) => void;
  onAssetMissing?: (detail: string) => void;
  /** Força só texto (teste/fallback). */
  textOnly?: boolean;
  /** Aula em andamento: faixa menor, sem chegar perto dos dígitos do cronômetro. */
  compact?: boolean;
}

export function AvatarOverlay({ notice, durationMs, preview, onShown, onAssetMissing, textOnly, compact }: AvatarOverlayProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [exiting, setExiting] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [hidden, setHidden] = useState(typeof document !== 'undefined' && document.visibilityState === 'hidden');
  const [motion] = useState(() => typeof window === 'undefined' || !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const shownRef = useRef(false);
  const missingRef = useRef<string[]>([]);

  // Slots seguros: abaixo de ~720 px de largura útil não cabem avatar + texto sem cobrir o cronômetro.
  useLayoutEffect(() => {
    const el = rootRef.current?.parentElement;
    if (!el) return;
    const check = () => setNarrow(el.clientWidth < 720);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onVis = () => setHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Confirmação de render: dois quadros depois de montado e com a aba visível.
  useEffect(() => {
    if (shownRef.current || hidden || !onShown) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (shownRef.current || !rootRef.current?.isConnected) return;
        shownRef.current = true;
        const textOnlyNow = textOnly || narrow;
        onShown(textOnlyNow ? 'Somente texto (espaço seguro insuficiente)' : null);
      });
    });
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
  }, [hidden, onShown, textOnly, narrow]);

  useEffect(() => {
    if (!Number.isFinite(durationMs)) return;
    const t = setTimeout(() => setExiting(true), Math.max(0, durationMs - EXIT_MS));
    return () => clearTimeout(t);
  }, [durationMs]);

  const cast = [...notice.cast].sort((a, b) => (a.slot === b.slot ? 0 : a.slot === 'left' ? -1 : 1));
  const showActors = !textOnly && !narrow && cast.length > 0;
  const left = showActors ? cast.filter((c) => c.slot === 'left') : [];
  const right = showActors ? cast.filter((c) => c.slot === 'right') : [];
  const missing = (m: CastMember) => {
    missingRef.current.push(m.avatarId);
    onAssetMissing?.(`Imagem de ${AVATAR_LABELS[m.avatarId]} indisponível; exibido sem o avatar.`);
  };
  const partnerOf = (m: CastMember): 'left' | 'right' | null => (cast.length === 2 ? (m.slot === 'left' ? 'right' : 'left') : null);
  const order = (m: CastMember) => cast.indexOf(m);

  return (
    <div
      ref={rootRef}
      className={`z3av-root ${compact ? 'z3av-compact' : ''} ${exiting ? 'z3av-exit' : ''} ${hidden ? 'z3av-paused' : ''} ${preview ? 'z3av-preview' : ''}`}
      role="status"
      aria-live="polite"
      data-testid="avatar-overlay"
      data-cast-mode={notice.castMode}
      data-text-only={showActors ? '0' : '1'}
    >
      <div className="z3av-stage">
        {left.map((m) => <Actor key={m.avatarId} member={m} index={order(m)} exiting={exiting} partnerSide={partnerOf(m)} durationMs={durationMs} duo={cast.length === 2} motion={motion} onMissing={() => missing(m)} />)}
        <div className={`z3av-card z3av-prio-${notice.priority}`} data-testid="avatar-card">
          <span className="z3av-kind">{AVATAR_NOTICE_TYPE_LABELS[notice.type]}</span>
          <p className="z3av-title">{notice.title}</p>
          <p className="z3av-text" data-testid="avatar-text">{notice.text}</p>
        </div>
        {right.map((m) => <Actor key={m.avatarId} member={m} index={order(m)} exiting={exiting} partnerSide={partnerOf(m)} durationMs={durationMs} duo={cast.length === 2} motion={motion} onMissing={() => missing(m)} />)}
      </div>
    </div>
  );
}

export default AvatarOverlay;
