import pose1 from './poses/aquecimento.svg?raw';
import pose2 from './poses/contagem.svg?raw';
import pose3 from './poses/esforco.svg?raw';
import pose4 from './poses/descanso.svg?raw';
import pose5 from './poses/ultimo-round.svg?raw';
import pose6 from './poses/concluido.svg?raw';
import pose7 from './poses/pr.svg?raw';
import pose8 from './poses/ranking.svg?raw';
import pose9 from './poses/meta.svg?raw';
import pose10 from './poses/lotado.svg?raw';
import pose11 from './poses/erro.svg?raw';
import pose12 from './poses/vazio.svg?raw';
import pose13 from './poses/carregando.svg?raw';
import pose14 from './poses/pausa.svg?raw';

export const poses = {
  aquecimento: pose1,
  contagem: pose2,
  esforco: pose3,
  descanso: pose4,
  'ultimo-round': pose5,
  concluido: pose6,
  pr: pose7,
  ranking: pose8,
  meta: pose9,
  lotado: pose10,
  erro: pose11,
  vazio: pose12,
  carregando: pose13,
  pausa: pose14,
} as const;
