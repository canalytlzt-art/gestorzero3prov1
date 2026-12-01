import { useQuery } from '@tanstack/react-query';
import { Link } from 'wouter';
import { CalendarDays, Gamepad2, Monitor, PenSquare, Timer } from 'lucide-react';
import { estimateProgramSec, position, zonedParts } from '@workspace/timer-engine';
import { timerKeys, useCan, useTimer, useTimerMe } from '../context';
import { useFrame, useRoom } from '../live/use-room';
import { Card, ConnectionPill, EmptyState, PhaseBadge, StatusChip, formatDuration } from '../components/ui';

export function OverviewPage() {
  const { backend, base, tvPath } = useTimer();
  const me = useTimerMe();
  const canEdit = useCan('program.edit');
  const today = zonedParts(Date.now()).date;
  const roomId = me.data?.rooms[0]?.id ?? null;
  const { room, status, presence, clock } = useRoom(roomId);
  useFrame(room?.session?.clock.status === 'running', 500);
  const programs = useQuery({ queryKey: timerKeys.programs(backend.kind, today, today), queryFn: () => backend.listPrograms(today, today) });
  const classes = useQuery({ queryKey: timerKeys.classes(backend.kind, today, today), queryFn: () => backend.listClasses(today, today) });
  const members = useQuery({ queryKey: timerKeys.members(backend.kind), queryFn: () => backend.listMembers() });
  const nowMin = zonedParts(Date.now()).minutes;
  const session = room?.session;
  const pos = session ? position(session.timeline, session.clock, clock.now()) : null;
  const mine = (classes.data ?? []).filter((c) => me.data?.memberId && c.coachId === me.data.memberId);

  const tiles = [
    { href: `${base}/comando`, label: 'Central de Comando', icon: <Gamepad2 size={20} />, hint: 'Operar a aula pelo celular' },
    { href: `${base}/rapido`, label: 'Cronômetro rápido', icon: <Timer size={20} />, hint: 'Iniciar em segundos' },
    { href: `${base}/calendario`, label: 'Calendário', icon: <CalendarDays size={20} />, hint: 'Mensal, semanal e diário' },
    { href: tvPath, label: 'Abrir modo TV', icon: <Monitor size={20} />, hint: 'Use no navegador da TV' },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="z3-surface flex items-center gap-3 p-4 transition hover:-translate-y-0.5" data-testid={`tile-${t.label}`}>
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[var(--z3-graphite)] text-[var(--z3-cyan)]">{t.icon}</span>
            <span><span className="block font-bold">{t.label}</span><span className="text-xs text-[var(--z3-text-3)]">{t.hint}</span></span>
          </Link>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="z3-eyebrow">sala agora</p>
            <span className="flex items-center gap-2"><ConnectionPill status={status} /><span className="z3-chip">{presence?.displays ? 'TV conectada' : 'TV offline'}</span></span>
          </div>
          {session && pos ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-lg font-extrabold">{session.title}</p><p className="text-sm text-[var(--z3-text-3)]">{session.coachName ? `Coach ${session.coachName}` : 'Cronômetro rápido'} · {pos.segment?.label}</p></div>
              <PhaseBadge phase={pos.phase} size="lg" />
            </div>
          ) : (
            <p className="mt-3 text-sm text-[var(--z3-text-3)]">Nenhuma sessão em andamento. A TV mostra a aula do horário e a próxima.</p>
          )}
        </Card>
        <Card>
          <p className="z3-eyebrow">programação de hoje</p>
          {(programs.data ?? []).length === 0 ? (
            <EmptyState title="Sem programação publicada hoje" action={canEdit ? <Link href={`${base}/calendario`} className="z3-btn z3-btn-primary"><PenSquare size={15} /> Programar</Link> : undefined} />
          ) : (
            programs.data!.map((p) => {
              const est = estimateProgramSec(p.content);
              return (
                <Link key={p.id} href={`${base}/programa/${p.id}`} className="mt-2 flex items-center justify-between rounded-xl border border-[var(--z3-border)] p-3 hover:bg-[var(--z3-surface-2)]">
                  <span><b>{p.title}</b><span className="block text-xs text-[var(--z3-text-3)]">{p.content.blocks.length} blocos · ~{formatDuration(est.knownSec)}</span></span>
                  <StatusChip status={p.status} />
                </Link>
              );
            })
          )}
        </Card>
      </div>
      <Card>
        <p className="z3-eyebrow">{mine.length ? 'suas aulas hoje' : 'aulas de hoje'}</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {(mine.length ? mine : classes.data ?? []).map((c) => {
            const [h, m] = c.startTime.split(':').map(Number);
            const soon = h * 60 + m - nowMin;
            return (
              <div key={c.id ?? c.slotId} className="flex items-center gap-3 rounded-xl border border-[var(--z3-border)] p-3">
                <span className="z3-digits text-3xl font-extrabold">{c.startTime}</span>
                <span className="min-w-0 flex-1"><span className="block truncate font-bold">{c.title}</span><span className="text-xs text-[var(--z3-text-3)]">{members.data?.find((x) => x.id === c.coachId)?.displayName ?? 'Sem coach'}{soon > 0 && soon <= 30 ? ` · começa em ${soon} min` : ''}</span></span>
                <StatusChip status={c.status} />
              </div>
            );
          })}
        </div>
        {classes.data?.length === 0 ? <p className="mt-2 text-sm text-[var(--z3-text-3)]">Nenhuma aula na grade de hoje.</p> : null}
      </Card>
    </div>
  );
}
