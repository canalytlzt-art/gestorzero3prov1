import { Mascote, type Estado } from './index';
import { poses } from './poses';

export default function Previa() {
  const dark = new URLSearchParams(location.search).get('mascote') === 'tv';
  const nomes = [
    'Aquecimento',
    'Contagem',
    'Esforço',
    'Descanso',
    'Último round',
    'Concluído',
    'Recorde pessoal',
    'Subiu no ranking',
    'Meta atingida',
    'Aula lotada',
    'Erro',
    'Sem resultados',
    'Carregando',
    'Pausa',
  ];
  return (
    <section
      style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 10 }}
    >
      {(Object.keys(poses) as Estado[]).map((estado, i) => (
        <div
          key={estado}
          style={{
            background: dark ? 'var(--z3-graphite)' : 'var(--z3-white)',
            color: dark ? 'var(--z3-white)' : 'var(--z3-graphite)',
            borderRadius: 16,
            textAlign: 'center',
            padding: '22px 0',
          }}
        >
          <Mascote estado={estado} tamanho={128} />
          <p>{nomes[i]}</p>
        </div>
      ))}
    </section>
  );
}
