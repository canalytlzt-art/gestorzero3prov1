import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type AvatarNotice, type CastMember, type GestureId, AVATAR_LABELS, AVATAR_NOTICE_TYPE_LABELS, resolveFrame } from '@workspace/timer-engine';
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

function Actor({ member, index, exiting, partnerSide, onMissing }: { member: CastMember; index: number; exiting: boolean; partnerSide: 'left' | 'right' | null; onMissing: () => void }) {
  const resolved = resolveFrame(member.avatarId, member.outfit, member.pose, member.gestureId);
  const [missing, setMissing] = useState(!resolved.frame);
  if (missing || !resolved.frame) return null;
  const seated = resolved.frame.pose === 'seated';
  const delay = index * PARTNER_DELAY_MS;
  const look = member.gestureId === 'look_partner' && partnerSide ? (partnerSide === 'right' ? 'z3av-look-right' : 'z3av-look-left') : '';
  return (
    <div
      className={`z3av-actor ${seated ? 'z3av-seated' : 'z3av-stand'} z3av-slot-${member.slot} ${exiting ? 'z3av-exit' : ''}`}
      style={{ ['--z3av-delay' as string]: `${delay}ms`, ['--z3av-enter' as string]: `${seated ? ENTER_SEAT_MS : ENTER_STAND_MS}ms`, ['--z3av-exit' as string]: `${EXIT_MS}ms` }}
      data-testid={`avatar-actor-${member.avatarId}`}
      data-frame={resolved.frame.file}
      data-exact={resolved.exact ? '1' : '0'}
    >
      <div className={`z3av-react ${REACTION[member.gestureId]} ${look}`}>
        <div className="z3av-idle">
          <img
            src={`${import.meta.env.BASE_URL}avatars/${resolved.frame.file}`}
            alt={AVATAR_LABELS[member.avatarId]}
            draggable={false}
            decoding="async"
            onError={() => { setMissing(true); onMissing(); }}
          />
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
        {left.map((m) => <Actor key={m.avatarId} member={m} index={order(m)} exiting={exiting} partnerSide={partnerOf(m)} onMissing={() => missing(m)} />)}
        <div className={`z3av-card z3av-prio-${notice.priority}`} data-testid="avatar-card">
          <span className="z3av-kind">{AVATAR_NOTICE_TYPE_LABELS[notice.type]}</span>
          <p className="z3av-title">{notice.title}</p>
          <p className="z3av-text" data-testid="avatar-text">{notice.text}</p>
        </div>
        {right.map((m) => <Actor key={m.avatarId} member={m} index={order(m)} exiting={exiting} partnerSide={partnerOf(m)} onMissing={() => missing(m)} />)}
      </div>
    </div>
  );
}

export default AvatarOverlay;
