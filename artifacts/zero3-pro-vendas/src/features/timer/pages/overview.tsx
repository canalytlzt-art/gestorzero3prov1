import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import { CalendarDays, FileDown, Gamepad2, Monitor, PenSquare, Timer, Users } from 'lucide-react';
import { attendanceSummary, position, zonedParts } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { useFrame, useRoom } from '../live/use-room';
import { Card, ConnectionPill, EmptyState, ErrorNote, PhaseBadge, StatusChip } from '../components/ui';
import { StatTile } from '../components/ds';
import type { ClassItem, DayOverview } from '../backend/types';

type OverviewClass = DayOverview['classes'][number];

/**
 * Visão geral operacional (V1.4). Todos os números vêm de dados reais do sistema:
 * grade/aulas do Timer e histórico de Ocupação (presentes). Sem dado → "Não informado".
 */
export function OverviewPage() {
  const { backend, base, tvPath } = useTimer();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const me = useTimerMe();
  const canEdit = useCan('program.edit');
  const canControl = useCan('session.control');
  // V1.6: briefing em PDF só para o Gestor (o servidor recusa os demais perfis).
  const canBriefing = useCan('briefing.download');
  const briefing = useMutation({
    mutationFn: () => backend.downloadBriefing(date),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `briefing-zero3-${date}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  });
  const today = zonedParts(Date.now()).date;
  const [date, setDate] = useState(today);
  const roomId = me.data?.rooms[0]?.id ?? null;
  const { room, status, presence, clock } = useRoom(roomId);
  useFrame(true, 1000);
  const ov = useQuery({ queryKey: [...timerKeys.all(backend.kind), 'overview', date], queryFn: () => backend.overview(date), refetchInterval: 30_000 });
  const session = room?.session;
  const pos = session ? position(session.timeline, session.clock, clock.now()) : null;
  const nowParts = zonedParts(Date.now());
  const open = useMutation({
    mutationFn: (c: ClassItem) => (c.id ? Promise.resolve(c) : backend.ensureClass(c.slotId!, c.date)),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: timerKeys.all(backend.kind) });
      setLocation(`${base}/aula/${c.id}`);
    },
  });

  const data = ov.data;
  const isToday = date === today;
  const upcoming = (data?.classes ?? []).filter((c) => c.status !== 'cancelled' && (!isToday || toMin(c.startTime) + c.durationMin > nowParts.minutes));
  const coaches = [...new Set((data?.classes ?? []).map((c) => c.coachName).filter(Boolean))] as string[];
  const rooms = [...new Set((data?.classes ?? []).map((c) => c.roomName).filter(Boolean))] as string[];

  const tiles = [
    { href: `${base}/comando`, label: 'Coach', icon: <Gamepad2 size={20} />, hint: 'Operar a aula pelo celular', show: canControl },
    { href: `${base}/rapido`, label: 'Cronômetro rápido', icon: <Timer size={20} />, hint: 'Independente da grade', show: canControl },
    { href: `${base}/calendario`, label: 'Calendário', icon: <CalendarDays size={20} />, hint: 'Mensal, semanal e diário', show: true },
    { href: tvPath, label: 'Abrir modo TV', icon: <Monitor size={20} />, hint: 'Use no navegador da TV', show: true },
  ].filter((t) => t.show);

  return (
    <div className="space-y-4" data-testid="overview-page">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="z3-eyebrow">operação do dia · horário de Brasília</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-3">
            <span className="z3-digits text-5xl font-extrabold" data-testid="overview-clock">{pad(Math.floor(nowParts.minutes / 60))}:{pad(nowParts.minutes % 60)}:{pad(new Date().getUTCSeconds())}</span>
            <span className="text-sm font-semibold text-[var(--z3-text-2)]">{fmtDate(date)}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canBriefing ? <button className="z3-btn z3-btn-dark" disabled={briefing.isPending} onClick={() => briefing.mutate()} data-testid="button-briefing"><FileDown size={15} /> {briefing.isPending ? 'Gerando…' : 'Baixar briefing do dia'}</button> : null}
          <input type="date" className="z3-input w-44" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Data" data-testid="overview-date" />
          {!isToday ? <button className="z3-btn z3-btn-ghost" onClick={() => setDate(today)}>Hoje</button> : null}
        </div>
      </div>
      <ErrorNote error={ov.error ?? open.error ?? briefing.error} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="overview-totals">
        <StatTile label="Aulas previstas" value={data ? String(data.totals.scheduled) : '—'} testId="kpi-scheduled" />
        <StatTile label="Em andamento" value={data ? String(data.totals.live) : '—'} tone="cyan" testId="kpi-live" />
        <StatTile label="Finalizadas" value={data ? String(data.totals.done) : '—'} tone="purple" testId="kpi-done" />
        <StatTile label="Canceladas" value={data ? String(data.totals.cancelled) : '—'} tone={data?.totals.cancelled ? 'warn' : 'neutral'} testId="kpi-cancelled" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr_1fr] [&>*]:min-w-0">
        <Card data-testid="overview-main-program">
          <p className="z3-eyebrow">treino principal do dia</p>
          {data?.mainProgram ? (
            <Link href={`${base}/programa/${data.mainProgram.id}`} className="mt-2 block rounded-xl border border-[var(--z3-border)] p-3 hover:bg-[var(--z3-surface-2)]">
              <span className="flex items-center justify-between gap-2"><b>{data.mainProgram.title}</b><StatusChip status={data.mainProgram.status} /></span>
              <span className="mt-1 block text-xs text-[var(--z3-text-3)]">{data.mainProgram.blocks} etapa(s) · {data.mainProgram.published ? 'publicado: visível para coaches e TV' : 'rascunho: não aparece na TV'}</span>
            </Link>
          ) : (
            <EmptyState title="Sem treino para esta data" action={canEdit ? <Link href={`${base}/calendario`} className="z3-btn z3-btn-primary"><PenSquare size={15} /> Programar</Link> : undefined} />
          )}
          {data && data.programs.length > 1 ? <p className="mt-2 text-xs text-[var(--z3-text-3)]">{data.programs.length - 1} treino(s) alternativo(s) disponível(is).</p> : null}
        </Card>
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="z3-eyebrow">sala e TV</p>
            <ConnectionPill status={status} />
          </div>
          <p className="mt-2 text-sm"><b>{me.data?.rooms[0]?.name ?? 'Sala'}</b> · <span data-testid="overview-tv-status">{presence?.displays ? `${presence.displays} TV conectada(s)` : 'nenhuma TV conectada'}</span></p>
          {session && pos ? (
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-sm"><b>{session.title}</b><span className="block text-xs text-[var(--z3-text-3)]">{pos.segment?.label}</span></span>
              <PhaseBadge phase={pos.phase} />
            </div>
          ) : (
            <p className="mt-2 text-sm text-[var(--z3-text-3)]">Timer disponível: nenhuma sessão em andamento.</p>
          )}
        </Card>
        <Card>
          <p className="z3-eyebrow">equipe e salas</p>
          <p className="mt-2 text-sm"><Users size={14} className="mr-1 inline" />{coaches.length ? coaches.join(', ') : 'Sem coaches definidos'}</p>
          <p className="mt-1 text-xs text-[var(--z3-text-3)]">Salas: {rooms.length ? rooms.join(', ') : '—'}</p>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="z3-surface flex items-center gap-3 p-4 transition hover:-translate-y-0.5" data-testid={`tile-${t.label}`}>
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[var(--z3-graphite)] text-[var(--z3-cyan)]">{t.icon}</span>
            <span><span className="block font-bold">{t.label}</span><span className="text-xs text-[var(--z3-text-3)]">{t.hint}</span></span>
          </Link>
        ))}
      </div>

      <Card data-testid="overview-classes">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="z3-eyebrow">{isToday ? 'próximas aulas' : 'aulas do dia'}</p>
          <p className="text-xs text-[var(--z3-text-3)]">Presentes: histórico de Ocupação. Inscritos sem dado: “Não informado”.</p>
        </div>
        {ov.isLoading ? <div className="skeleton mt-2 h-20 rounded-xl" /> : null}
        <div className="mt-2 grid gap-2 md:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
          {upcoming.map((c) => <ClassRow key={c.id ?? c.slotId} c={c} nowMin={isToday ? nowParts.minutes : null} onOpen={() => open.mutate(c)} />)}
        </div>
        {data && upcoming.length === 0 ? <p className="mt-2 text-sm text-[var(--z3-text-3)]">{isToday ? 'Não há mais aulas hoje.' : 'Nenhuma aula na grade desta data.'}</p> : null}
      </Card>
    </div>
  );
}

function ClassRow({ c, nowMin, onOpen }: { c: OverviewClass; nowMin: number | null; onOpen: () => void }) {
  const soon = nowMin === null ? null : toMin(c.startTime) - nowMin;
  const cell = (label: string, value: number | string | null | undefined) => (
    <span className="flex flex-col"><span className="text-[10px] font-bold uppercase tracking-wide text-[var(--z3-text-3)]">{label}</span><span className={`text-sm font-bold ${value == null ? 'text-[var(--z3-text-3)]' : ''}`}>{value == null ? 'Não informado' : value}</span></span>
  );
  return (
    <button onClick={onOpen} className="rounded-xl border border-[var(--z3-border)] p-3 text-left transition hover:border-[var(--z3-select)] hover:bg-[var(--z3-surface-2)]" data-testid={`overview-class-${c.startTime}`}>
      <span className="flex items-center gap-3">
        <span className="z3-digits text-3xl font-extrabold">{c.startTime}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">{c.title}</span>
          <span className="block truncate text-xs text-[var(--z3-text-3)]">{c.coachName ?? 'Sem coach'}{c.substituted ? ' (substituto)' : ''}{c.roomName ? ` · ${c.roomName}` : ''}{soon !== null && soon > 0 && soon <= 30 ? ` · começa em ${soon} min` : ''}</span>
        </span>
        <StatusChip status={c.status} />
      </span>
      <span className="mt-2 grid grid-cols-4 gap-2 border-t border-[var(--z3-border)] pt-2">
        {cell('Capacidade', c.capacity)}
        {cell('Inscritos', c.enrolledCount)}
        {cell('Presentes', c.presentCount)}
        {cell('Ocupação', attendanceSummary(c.presentCount, c.capacity).pct === null ? null : `${attendanceSummary(c.presentCount, c.capacity).pct!.toFixed(1).replace('.', ',')}%`)}
      </span>
      {c.checkinCount !== null && c.checkinCount !== undefined ? <span className="mt-1 block text-xs text-[var(--z3-text-3)]">Check-in registrado no Gestor: {c.checkinCount}</span> : null}
    </button>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
