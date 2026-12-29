import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { Bell, BookOpen, CalendarDays, Gamepad2, LayoutGrid, Library, Monitor, Settings2, SlidersHorizontal, Timer, Users, Volume2 } from 'lucide-react';
import { useCan, useTimer } from '../context';
import { Card, PageHeader } from '../components/ui';

/**
 * Manual interno do Timer (V1.4). Cada recurso traz o status real:
 * Disponível (funciona localmente e no Worker), Experimental (funciona, mas depende de
 * validação em infraestrutura real) e Planejado (ainda não desenvolvido).
 */
type Status = 'available' | 'experimental' | 'planned';
const STATUS: Record<Status, { label: string; cls: string }> = {
  available: { label: 'Disponível', cls: 'bg-[var(--z3-cyan-soft)] text-[var(--z3-cyan-ink)] border-[var(--z3-cyan)]/40' },
  experimental: { label: 'Experimental', cls: 'bg-[var(--z3-purple-soft)] text-[var(--z3-purple-ink)] border-[var(--z3-purple)]/40' },
  planned: { label: 'Planejado', cls: 'bg-[var(--z3-surface-2)] text-[var(--z3-text-3)] border-[var(--z3-border)]' },
};

interface Topic {
  id: string;
  title: string;
  status: Status;
  icon: React.ReactNode;
  steps: string[];
  note?: string;
}

const TOPICS: Topic[] = [
  {
    id: 'treino-dia', title: 'Cadastrar o treino do dia', status: 'available', icon: <CalendarDays size={18} />,
    steps: ['Abra Calendário ou Gestão de treinos e escolha a data.', 'Crie a programação: ela vira o treino principal do dia e vale para todas as aulas daquela data.', 'Monte as etapas no planejamento (duração, formato, transição) e publique quando estiver pronta.'],
    note: 'Rascunhos não aparecem para coaches nem na TV.',
  },
  {
    id: 'biblioteca', title: 'Biblioteca de treinos', status: 'available', icon: <Library size={18} />,
    steps: ['Em Configurações › Biblioteca, crie modelos (WOD, aquecimento, skill, força, mobilidade…).', 'Busque e filtre por nome, categoria e formato; visualize, edite, duplique ou exclua.', 'Use "Utilizar em uma programação" para criar uma programação a partir do modelo.'],
    note: 'Nada é salvo automaticamente na biblioteca.',
  },
  {
    id: 'vincular', title: 'Vincular um treino da biblioteca', status: 'available', icon: <BookOpen size={18} />,
    steps: ['No editor da programação, clique em "Vincular treino".', 'Escolha o modelo (busca, categoria, prévia, duração e etapas).', 'Adicione como nova etapa, importe todas as etapas ou substitua (com confirmação).'],
    note: 'É feita uma cópia: o modelo original nunca é alterado; a programação guarda a referência de origem.',
  },
  {
    id: 'alternativo', title: 'Treinos alternativos e ativação', status: 'available', icon: <SlidersHorizontal size={18} />,
    steps: ['Crie outra programação na mesma data: ela entra como alternativa.', 'Na aula (ou na ficha do calendário) use "Ativar treino" e escolha o escopo: somente esta aula, todas as aulas da sala no dia ou a sessão atual.', '"Definir como principal" troca o treino padrão do dia.'],
    note: 'Ativar em uma aula não altera as outras. Uma sessão ao vivo só é trocada após confirmação explícita.',
  },
  {
    id: 'professores', title: 'Gestão de professores e grade', status: 'available', icon: <Users size={18} />,
    steps: ['Em Gestão de professores, selecione o profissional e clique em "Gerenciar grade".', 'Defina dias da semana, horários, sala, duração, capacidade e período (mês, intervalo ou sem fim).', 'Confira a prévia (dias, aulas, existentes, conflitos, férias e feriados) antes de confirmar.', 'Cadastre férias/afastamentos com substituto: as aulas do período passam ao substituto ou ficam suspensas.'],
    note: 'A grade é a mesma grade oficial do Timer; horários repetidos não são duplicados. Aulas passadas são preservadas.',
  },
  {
    id: 'aula', title: 'Alterar ou excluir uma aula', status: 'available', icon: <LayoutGrid size={18} />,
    steps: ['Abra a aula e use "Ações da aula".', 'Escolha o escopo: somente esta, esta e as seguintes, ou todas.', 'Cancelar mantém o registro; excluir remove a aula da grade.'],
    note: 'Excluir uma aula nunca exclui o treino do dia. Aulas em andamento ou finalizadas não podem ser excluídas.',
  },
  {
    id: 'coach', title: 'Operar a aula (Coach)', status: 'available', icon: <Gamepad2 size={18} />,
    steps: ['Abra Coach · Central de Comando no celular.', 'Carregue a aula da grade e inicie; pause, avance e ajuste o tempo quando necessário.', 'Nos últimos segundos da etapa, confirme ou adie a transição.'],
  },
  {
    id: 'rapido', title: 'Cronômetro rápido', status: 'available', icon: <Timer size={18} />,
    steps: ['Abra Cronômetro rápido, escolha o formato e inicie.', 'Funciona independentemente da grade e do treino do dia.'],
  },
  {
    id: 'tv', title: 'TV da sala', status: 'experimental', icon: <Monitor size={18} />,
    steps: ['Em Salas e TVs, toque em Tela da TV → Copiar link e cole o link no navegador da TV (sem login e sem código).', 'Sem aula carregada, a TV fica em espera mostrando a próxima aula.', 'Se a conexão cair, a TV indica "conexão perdida" (diferente de "sem aula") e reconecta sozinha.'],
    note: 'Sincronização em tempo real validada localmente; pendente validação no Cloudflare real (Durable Objects).',
  },
  {
    id: 'avisos', title: 'Avisos institucionais na TV', status: 'experimental', icon: <Bell size={18} />,
    steps: ['Em Configurações › Avisos institucionais, crie o aviso com período, janela de horário e salas.', 'Defina a regularidade por intervalo (10/15/20/30 min) ou por frequência (2/3/4 por hora), a duração, a animação e a apresentação.', 'Use a prévia de distribuição para conferir os horários e "Exibir agora na TV" para testar.'],
    note: 'Avisos nunca pausam o cronômetro: são adiados na preparação, largada, últimos segundos e transições; durante a atividade só aparecem em faixa ou painel lateral. Após reconexão, exibições perdidas não são repetidas.',
  },
  {
    id: 'ocupacao', title: 'Participação na Visão geral', status: 'available', icon: <Users size={18} />,
    steps: ['A Visão geral mostra capacidade, inscritos, presentes e vagas por aula.', 'Presentes vêm do histórico de Ocupação/Check-in já lançado no Gestor.', 'Sem dado de inscritos, aparece "Não informado".'],
    note: 'Não há integração com Tecnofit ou outro sistema externo.',
  },
  {
    id: 'audio', title: 'Áudio', status: 'available', icon: <Volume2 size={18} />,
    steps: ['Em Configurações › Áudio, ajuste volume e sinais por fase.'],
  },
  {
    id: 'config', title: 'Salas, perfis e permissões', status: 'available', icon: <Settings2 size={18} />,
    steps: ['Administrativo: profissionais, perfis (Administrador, Head Coach, Coach) e mensagem institucional.', 'Salas e TVs: salas independentes, cada uma com sua sessão e o link da sua TV.'],
  },
  {
    id: 'integracoes', title: 'Integração com sistemas de check-in externos', status: 'planned', icon: <Bell size={18} />,
    steps: ['Ainda não desenvolvida. Nenhum dado externo é simulado.'],
  },
];

export function SupportPage() {
  const { base } = useTimer();
  const canConfig = useCan('settings.manage');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const list = useMemo(
    () => TOPICS.filter((t) => (filter === 'all' || t.status === filter) && (!q || `${t.title} ${t.steps.join(' ')} ${t.note ?? ''}`.toLowerCase().includes(q.toLowerCase()))),
    [q, filter],
  );
  return (
    <div className="space-y-4" data-testid="support-page">
      <PageHeader eyebrow="Manual interno" title="Suporte do Timer">
        <p className="text-sm text-[var(--z3-text-2)]">Como usar cada recurso, com o status real de cada um.</p>
      </PageHeader>
      <div className="flex flex-wrap items-center gap-2">
        <input className="z3-input max-w-xs" placeholder="Buscar no manual" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar no manual" data-testid="support-search" />
        {(['all', 'available', 'experimental', 'planned'] as const).map((s) => (
          <button key={s} className="z3-chip" aria-pressed={filter === s} onClick={() => setFilter(s)}>
            {s === 'all' ? 'Todos' : STATUS[s].label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((t) => (
          <Card key={t.id} className="p-5" data-testid={`support-${t.id}`}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="flex items-center gap-2 font-bold"><span className="text-[var(--z3-purple-ink)]">{t.icon}</span>{t.title}</h3>
              <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${STATUS[t.status].cls}`}>{STATUS[t.status].label}</span>
            </div>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-[var(--z3-text-2)]">
              {t.steps.map((s) => <li key={s}>{s}</li>)}
            </ol>
            {t.note ? <p className="mt-3 rounded-xl bg-[var(--z3-surface-2)] px-3 py-2 text-xs text-[var(--z3-text-2)]">{t.note}</p> : null}
          </Card>
        ))}
        {list.length === 0 ? <p className="text-sm text-[var(--z3-text-3)]">Nenhum tópico encontrado.</p> : null}
      </div>
      {canConfig ? <p className="text-xs text-[var(--z3-text-3)]">Configurações gerais em <Link href={`${base}/config`} className="font-bold text-[var(--z3-purple-ink)] underline">Configurações do Timer</Link>.</p> : null}
    </div>
  );
}

export const CONFIG_AREAS: Array<{ path: string; label: string; hint: string; icon: React.ReactNode; testId: string }> = [
  { path: '/admin', label: 'Administrativo', hint: 'Profissionais, perfis e mensagem institucional', icon: <Settings2 size={20} />, testId: 'config-admin' },
  { path: '/salas', label: 'Salas e TVs', hint: 'Salas, grade e o link da TV de cada sala', icon: <Monitor size={20} />, testId: 'config-rooms' },
  { path: '/audio', label: 'Áudio', hint: 'Volume e sinais sonoros', icon: <Volume2 size={20} />, testId: 'config-audio' },
  { path: '/biblioteca', label: 'Biblioteca', hint: 'Modelos reutilizáveis de treinos e aulas', icon: <Library size={20} />, testId: 'config-library' },
  { path: '/avisos', label: 'Avisos institucionais e TV', hint: 'Mensagens na TV sem interromper o treino', icon: <Bell size={20} />, testId: 'config-notices' },
];

export function ConfigHubPage() {
  const { base } = useTimer();
  return (
    <div className="space-y-4" data-testid="config-hub">
      <PageHeader eyebrow="Timer" title="Configurações" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {CONFIG_AREAS.map((a) => (
          <Link key={a.path} href={`${base}${a.path}`} className="z3-surface flex items-center gap-3 p-4 transition hover:-translate-y-0.5" data-testid={a.testId}>
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[var(--z3-purple-soft)] text-[var(--z3-purple-ink)]">{a.icon}</span>
            <span><span className="block font-bold">{a.label}</span><span className="text-xs text-[var(--z3-text-3)]">{a.hint}</span></span>
          </Link>
        ))}
      </div>
    </div>
  );
}
