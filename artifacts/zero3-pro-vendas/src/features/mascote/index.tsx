import { useEffect, useState } from 'react';
import { poses } from './poses';
import './movimento.css';

export type Estado = keyof typeof poses;
type Props = { estado: Estado; tamanho?: number; segundo?: 1 | 2 | 3 };

// Apenas arquivos locais versionados. O relógio externo determina o quadro.
export function Mascote({ estado, tamanho = 72, segundo = 3 }: Props) {
  const [esperou, setEsperou] = useState(false);
  useEffect(() => {
    if (estado !== 'carregando') {
      setEsperou(false);
      return;
    }
    const id = setTimeout(() => setEsperou(true), 300);
    return () => clearTimeout(id);
  }, [estado]);
  if (estado === 'carregando' && !esperou) return null;
  const html =
    estado === 'contagem'
      ? poses.contagem.replaceAll('>3<', '>' + Number(segundo) + '<')
      : poses[estado];
  return (
    <span
      key={estado === 'contagem' ? segundo : estado}
      aria-hidden="true"
      className={'z3-mascote z3-m-' + estado}
      style={{ width: tamanho }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export type Conquista = { id: string; estado: 'pr' | 'ranking' };
declare global {
  interface WindowEventMap {
    'z3:conquista': CustomEvent<Conquista>;
  }
}

// A origem deve confirmar a conquista antes de publicar o evento.
export function ConquistaScoreboard() {
  const [evento, setEvento] = useState<Conquista>();
  useEffect(() => {
    function receber({ detail }: CustomEvent<Conquista>) {
      if (detail?.estado === 'pr' || detail?.estado === 'ranking')
        setEvento(detail);
    }
    window.addEventListener('z3:conquista', receber);
    return () => window.removeEventListener('z3:conquista', receber);
  }, []);
  useEffect(() => {
    if (!evento) return;
    const id = setTimeout(() => setEvento(undefined), 4000);
    return () => clearTimeout(id);
  }, [evento]);
  return evento ? (
    <div role="status">
      <Mascote key={evento.id} estado={evento.estado} />
      {evento.estado === 'pr'
        ? 'Recorde pessoal confirmado'
        : 'Você subiu no ranking'}
    </div>
  ) : null;
}

export function MetaBatida({ vendas, alvo }: { vendas: bigint; alvo: bigint }) {
  const [anterior, setAnterior] = useState(vendas);
  const [mostrar, setMostrar] = useState(false);
  useEffect(() => {
    if (anterior < alvo && vendas >= alvo) setMostrar(true);
    if (vendas < alvo) setMostrar(false);
    setAnterior(vendas);
  }, [anterior, vendas, alvo]);
  return mostrar ? <Mascote estado="meta" tamanho={56} /> : null;
}
