import {
  type Actor,
  type CommandEnvelope,
  type ProgramContent,
  type ResolvedClass,
  type RoomState,
  type ServerMessage,
  type TimerRole,
  addDays,
  applyRoomCommand,
  can,
  coachOnDate,
  normalizeNotices,
  planGrade,
  slotActiveOn,
  initialRoom,
  isProgramVisible,
  permissionsFor,
  pickRelevantClass,
  programContentSchema,
  publicProgramContent,
  publicRoomView,
  settleRoom,
  weekdayOf,
  zonedParts,
} from '@workspace/timer-engine';
import { DEMO_MEMBERS, DEMO_ROOM, demoPrograms, demoSlots, demoTemplates } from './demo-seed';
import {
  TimerApiError,
  type Absence,
  type ClassItem,
  type GradeConfig,
  type Member,
  type Program,
  type RoomConnection,
  type RoomListener,
  type Slot,
  type Template,
  type TimerBackend,
  type TimerSettings,
} from './types';

/**
 * Backend de DEMONSTRAÇÃO (prévia local). Usa o mesmo motor da produção
 * (applyRoomCommand) e sincroniza abas do mesmo navegador via BroadcastChannel.
 * Dados fictícios, persistidos apenas no localStorage deste navegador.
 * Não é autenticação: o perfil é escolhido no banner da demonstração.
 */
const STORE_KEY = 'zero3-timer-demo-v1';
const ROOM_KEY = 'zero3-timer-demo-room-v1';
const ROLE_KEY = 'zero3-timer-demo-role';

interface DemoClass extends ClassItem {
  id: string;
  override: ProgramContent | null;
  hidden?: boolean;
}

interface DemoDb {
  absences?: Absence[];
  members: Member[];
  slots: Slot[];
  programs: Program[];
  classes: DemoClass[];
  templates: Template[];
  settings: TimerSettings;
}

const memberIdForRole: Record<TimerRole, string | null> = { admin: null, head_coach: 'mem-ana', coach: 'mem-bruno', display: null };

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // modo privado/armazenamento bloqueado: segue só em memória
  }
}

export function getDemoRole(): TimerRole {
  const value = safeGet(ROLE_KEY);
  return value === 'head_coach' || value === 'coach' || value === 'admin' ? value : 'admin';
}
export function setDemoRole(role: TimerRole): void {
  safeSet(ROLE_KEY, role);
}
export function resetDemoData(): void {
  try {
    localStorage.removeItem(STORE_KEY);
    localStorage.removeItem(ROOM_KEY);
  } catch {
    // ignora
  }
}

const delay = <T,>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(structuredClone(value)), 60));
const fail = (status: number, message: string, code: string): never => {
  throw new TimerApiError(message, status, code);
};
const uid = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

export function createDemoTimerBackend(): TimerBackend {
  let memory: DemoDb | null = null;
  let memoryRoom: RoomState | null = null;

  const load = (): DemoDb => {
    const raw = safeGet(STORE_KEY);
    if (raw) {
      try {
        const db = JSON.parse(raw) as DemoDb;
        // Normaliza conteúdos antigos com os padrões atuais do schema (ex.: duração da aula).
        return {
          ...db,
          programs: normalizeKinds(db.programs).map((p) => ({ ...p, content: programContentSchema.parse(p.content) })),
          absences: db.absences ?? [],
          classes: db.classes.map((c) => ({ ...c, override: c.override ? programContentSchema.parse(c.override) : null })),
          templates: db.templates.map((t) => ({ ...t, content: programContentSchema.parse(t.content) })),
        };
      } catch {
        // recria
      }
    }
    if (memory) return memory;
    const seeded: DemoDb = {
      members: DEMO_MEMBERS,
      slots: demoSlots(),
      programs: demoPrograms(),
      classes: [],
      absences: [],
      templates: demoTemplates(),
      settings: {
        announcements: normalizeNotices([
          { id: 'a1', title: 'Open Box de sábado', message: 'Sábado tem Open Box às 09:00 — traga um amigo! (aviso fictício)', mode: 'frequency', perHour: 4, durationSec: 10, presentation: 'band', animation: 'rise', priority: 2 },
          { id: 'a2', title: 'Hidratação', message: 'Hidrate-se entre os blocos. (aviso fictício)', mode: 'interval', intervalMin: 20, durationSec: 8, presentation: 'side', animation: 'fade', priority: 1 },
        ]),
        institutional: { message: 'Zero3 PRO · treine com intenção.' },
        holidays: [],
      },
    };
    save(seeded);
    return seeded;
  };
  const save = (db: DemoDb) => {
    memory = db;
    safeSet(STORE_KEY, JSON.stringify(db));
  };

  const role = () => getDemoRole();
  const actor = (): Actor => {
    const r = role();
    const member = DEMO_MEMBERS.find((m) => m.id === memberIdForRole[r]);
    return { role: r, userId: member ? `email:${member.email}` : 'email:admin@exemplo.invalid', name: member?.displayName ?? 'Admin (demo)' };
  };
  const require = (permission: Parameters<typeof can>[1]) => {
    if (!can(role(), permission)) fail(403, 'Seu perfil (demo) não tem permissão para esta ação.', 'timer_forbidden');
  };

  // ------------------------------------------------------------ sala ao vivo (local)
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('zero3-timer-demo') : null;
  const listeners = new Set<{ listener: RoomListener; asDisplay: boolean }>();

  const loadRoom = (): RoomState => {
    const raw = safeGet(ROOM_KEY);
    if (raw) {
      try {
        return JSON.parse(raw) as RoomState;
      } catch {
        // recria
      }
    }
    return memoryRoom ?? initialRoom(DEMO_ROOM.id, DEMO_ROOM.name, Date.now());
  };
  const saveRoom = (room: RoomState) => {
    memoryRoom = room;
    safeSet(ROOM_KEY, JSON.stringify(room));
  };
  const emitLocal = (room: RoomState) => {
    for (const { listener, asDisplay } of listeners) {
      listener.onMessage({ type: 'state', room: asDisplay ? publicRoomView(room) : room, serverNow: Date.now() });
    }
  };
  channel?.addEventListener('message', (event: MessageEvent<{ type: 'state'; room: RoomState }>) => {
    if (event.data?.type === 'state') emitLocal(event.data.room);
  });
  const presence = () => {
    const displays = [...listeners].filter((l) => l.asDisplay).length;
    for (const { listener } of listeners) listener.onMessage({ type: 'presence', controllers: listeners.size - displays, displays });
  };

  const effective = (cls: DemoClass, publicOnly: boolean) => {
    const db = load();
    // Sem vínculo explícito: treino PRINCIPAL da data (como o servidor).
    const program = cls.programId
      ? db.programs.find((p) => p.id === cls.programId) ?? null
      : db.programs.find((p) => p.date === cls.date && p.kind === 'main' && p.status !== 'archived' && (isProgramVisible(p, Date.now()) || (can(role(), 'timer.view_drafts') && !publicOnly))) ?? null;
    const published = program ? isProgramVisible(program, Date.now()) : false;
    const allowed = published || (can(role(), 'timer.view_drafts') && !publicOnly);
    let content: ProgramContent | null = null;
    let source: 'override' | 'program' | 'none' = 'none';
    if (allowed && cls.override) {
      content = cls.override;
      source = 'override';
    } else if (allowed && program) {
      content = program.content;
      source = 'program';
    }
    if (content && publicOnly) content = publicProgramContent(content);
    return { content, source, program };
  };

  const resolveClass = (classId: string): ResolvedClass | null => {
    const db = load();
    const cls = db.classes.find((c) => c.id === classId);
    if (!cls) return null;
    const { content } = effective(cls, false);
    if (!content?.blocks.length) return null;
    const coach = db.members.find((m) => m.id === cls.coachId);
    return { classInstanceId: cls.id, title: `${cls.startTime} · ${cls.title}`, coachName: coach?.displayName ?? null, assignedUserId: coach ? `email:${coach.email}` : null, content, contentRevision: cls.revision };
  };

  const execute = (envelope: CommandEnvelope) => {
    const before = settleRoom(loadRoom(), Date.now());
    const { room, result } = applyRoomCommand(before, envelope, actor(), { now: Date.now(), newId: () => crypto.randomUUID(), resolveClass });
    if (result.ok && result.code !== 'duplicate') {
      saveRoom(room);
      // Marca a aula como "ao vivo" quando inicia (como o servidor).
      const session = room.session;
      if (session?.classInstanceId && session.clock.status === 'running' && before.session?.clock.status === 'waiting') {
        const db = load();
        save({ ...db, classes: db.classes.map((c) => (c.id === session.classInstanceId ? { ...c, status: 'live' } : c)) });
      }
      if (session?.classInstanceId && (session.clock.status === 'finished' || session.clock.status === 'cancelled') && before.session?.clock.status !== session.clock.status) {
        const db = load();
        save({ ...db, classes: db.classes.map((c) => (c.id === session.classInstanceId ? { ...c, status: session.clock.status === 'finished' ? 'done' : 'scheduled' } : c)) });
      }
      emitLocal(room);
      channel?.postMessage({ type: 'state', room });
    }
    return { room: result.ok ? room : before, result };
  };

  const listClasses = (from: string, to: string): ClassItem[] => {
    const db = load();
    const inRange = db.classes.filter((c) => c.date >= from && c.date <= to);
    const taken = new Set(inRange.map((c) => `${c.slotId}:${c.date}`));
    const existing = inRange.filter((c) => !c.hidden);
    const virtual: ClassItem[] = [];
    for (let date = from; date <= to; date = addDays(date, 1)) {
      for (const slot of db.slots) {
        if (!slotActiveOn(slot, date) || taken.has(`${slot.id}:${date}`)) continue;
        const coach = coachOnDate(slot.defaultCoachId, date, db.absences ?? []);
        virtual.push({ id: null, date, slotId: slot.id, roomId: slot.roomId, startTime: slot.startTime, durationMin: slot.durationMin, title: slot.title, coachId: coach.coachId, programId: null, hasOverride: false, status: coach.suspended ? 'cancelled' : 'scheduled', revision: 0, capacity: slot.capacity ?? null, enrolledCount: null, substituted: coach.substituted, suspended: coach.suspended });
      }
    }
    return [...existing.map(({ override, hidden: _h, ...c }) => ({ ...c, hasOverride: override !== null })), ...virtual].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  };

  const ensureClass = (slotId: string, date: string): DemoClass => {
    const db = load();
    const found = db.classes.find((c) => c.slotId === slotId && c.date === date);
    if (found) return found;
    const slot = db.slots.find((s) => s.id === slotId) ?? fail(404, 'Horário não encontrado.', 'slot_not_found');
    const coach = coachOnDate(slot.defaultCoachId, date, db.absences ?? []);
    const cls: DemoClass = { id: uid('cls'), date, slotId, roomId: slot.roomId, startTime: slot.startTime, durationMin: slot.durationMin, title: slot.title, coachId: coach.coachId, programId: null, hasOverride: false, status: coach.suspended ? 'cancelled' : 'scheduled', revision: 1, override: null, capacity: slot.capacity ?? null, enrolledCount: null };
    save({ ...db, classes: [...db.classes, cls] });
    return cls;
  };

  const updateProgram = (id: string, expectedRevision: number, patch: Partial<Program>): Program => {
    const db = load();
    const current = db.programs.find((p) => p.id === id) ?? fail(404, 'Programação não encontrada.', 'program_not_found');
    if (current.revision !== expectedRevision) fail(409, 'A programação foi alterada por outra pessoa. Recarregue antes de salvar.', 'program_revision_conflict');
    const next: Program = { ...current, ...patch, revision: current.revision + 1, updatedAt: new Date().toISOString(), updatedBy: actor().userId };
    save({ ...db, programs: db.programs.map((p) => (p.id === id ? next : p)) });
    return next;
  };

  const visible = (programs: Program[]) => (can(role(), 'timer.view_drafts') ? programs : programs.filter((p) => isProgramVisible(p, Date.now())));

  return {
    kind: 'demo',
    me: () => delay({ role: role(), name: actor().name, memberId: memberIdForRole[role()], email: null, permissions: permissionsFor(role()), rooms: [DEMO_ROOM] }),
    listMembers: () => delay(load().members),
    saveMember: async (input) => {
      require('members.manage');
      const db = load();
      const member = { ...input, id: input.id ?? uid('mem') } as Member;
      save({ ...db, members: input.id ? db.members.map((m) => (m.id === input.id ? member : m)) : [...db.members, member] });
      return delay(member);
    },
    listRooms: () => delay([DEMO_ROOM]),
    saveRoom: async () => fail(400, 'A demonstração possui uma sala fixa.', 'demo_fixed_room'),
    listSlots: () => delay(load().slots),
    saveSlot: async (input) => {
      require('class.assign');
      const db = load();
      const slot = { ...input, id: input.id ?? uid('slot') } as Slot;
      save({ ...db, slots: input.id ? db.slots.map((s) => (s.id === input.id ? slot : s)) : [...db.slots, slot] });
      return delay(slot);
    },
    listPrograms: async (from, to) => delay(visible(load().programs.filter((p) => p.date >= from && p.date <= to && p.status !== 'archived'))),
    getProgram: async (id) => {
      const program = visible(load().programs).find((p) => p.id === id) ?? fail(404, 'Programação não encontrada.', 'program_not_found');
      return delay(program);
    },
    createProgram: async (input) => {
      require('program.edit');
      const db = load();
      const hasMain = db.programs.some((p) => p.date === input.date && p.kind === 'main' && p.status !== 'archived');
      const program: Program = { id: uid('prg'), date: input.date, title: input.title, status: 'draft', kind: hasMain ? 'alternative' : 'main', publishAt: null, content: input.content, revision: 1, updatedAt: new Date().toISOString(), updatedBy: actor().userId };
      save({ ...db, programs: [...db.programs, program] });
      return delay(program);
    },
    updateProgram: async (id, input) => {
      require('program.edit');
      const { expectedRevision, ...patch } = input;
      return delay(updateProgram(id, expectedRevision, patch));
    },
    publishProgram: async (id, expectedRevision, publishAt) => {
      require('program.publish');
      return delay(updateProgram(id, expectedRevision, { status: 'published', publishAt }));
    },
    unpublishProgram: async (id, expectedRevision) => {
      require('program.publish');
      return delay(updateProgram(id, expectedRevision, { status: 'draft', publishAt: null }));
    },
    archiveProgram: async (id, expectedRevision) => {
      require('program.edit');
      return delay(updateProgram(id, expectedRevision, { status: 'archived' }));
    },
    copyProgram: async (programId, toDate, blockIds) => {
      require('program.edit');
      const db = load();
      const source = db.programs.find((p) => p.id === programId) ?? fail(404, 'Programação não encontrada.', 'program_not_found');
      const blocks = (blockIds?.length ? source.content.blocks.filter((b) => blockIds.includes(b.id)) : source.content.blocks).map((b) => ({ ...b, id: uid('blk') }));
      const program: Program = { ...source, id: uid('prg'), date: toDate, status: 'draft', publishAt: null, revision: 1, content: { ...source.content, blocks }, updatedAt: new Date().toISOString() };
      save({ ...db, programs: [...db.programs, program] });
      return delay(program);
    },
    copyWeek: async (fromWeekStart, toWeekStart) => {
      require('program.edit');
      const db = load();
      const created: Program[] = [];
      for (const source of db.programs.filter((p) => p.date >= fromWeekStart && p.date <= addDays(fromWeekStart, 6) && p.status !== 'archived')) {
        const offset = Math.round((Date.parse(source.date) - Date.parse(fromWeekStart)) / 86_400_000);
        created.push({ ...source, id: uid('prg'), date: addDays(toWeekStart, offset), status: 'draft', publishAt: null, revision: 1, content: { ...source.content, blocks: source.content.blocks.map((b) => ({ ...b, id: uid('blk') })) } });
      }
      save({ ...db, programs: [...db.programs, ...created] });
      return delay(created);
    },
    listClasses: async (from, to) => delay(listClasses(from, to)),
    ensureClass: async (slotId, date) => {
      const { override, ...cls } = ensureClass(slotId, date);
      return delay({ ...cls, hasOverride: override !== null });
    },
    createClass: async (input) => {
      require('class.assign');
      const db = load();
      const cls: DemoClass = { ...input, id: uid('cls'), slotId: null, hasOverride: false, status: 'scheduled', revision: 1, override: null };
      save({ ...db, classes: [...db.classes, cls] });
      return delay(cls);
    },
    getClass: async (id) => {
      const cls = load().classes.find((c) => c.id === id) ?? fail(404, 'Aula não encontrada.', 'class_not_found');
      const eff = effective(cls, false);
      return delay({ class: cls, content: eff.content, source: eff.source, program: eff.program ? { id: eff.program.id, title: eff.program.title, status: eff.program.status, revision: eff.program.revision } : null });
    },
    updateClass: async (id, input) => {
      const db = load();
      const cls = db.classes.find((c) => c.id === id) ?? fail(404, 'Aula não encontrada.', 'class_not_found');
      if (cls.revision !== input.expectedRevision) fail(409, 'A aula foi alterada por outra pessoa. Recarregue antes de salvar.', 'class_revision_conflict');
      const assigning = ['coachId', 'programId', 'status', 'startTime', 'durationMin', 'title', 'capacity'].some((key) => key in input && (input as Record<string, unknown>)[key] !== undefined);
      if (assigning) require('class.assign');
      const ownClass = cls.coachId !== null && cls.coachId === memberIdForRole[role()];
      if (input.enrolledCount !== undefined && !ownClass && !can(role(), 'class.assign')) fail(403, 'Somente o coach da aula ou a gestão pode informar inscritos.', 'timer_forbidden');
      if (input.override !== undefined) {
        const own = cls.coachId !== null && cls.coachId === memberIdForRole[role()];
        if (!can(role(), 'class.edit_any') && !(own && can(role(), 'class.edit_own'))) fail(403, 'Você só pode adaptar as suas próprias aulas.', 'timer_forbidden');
        if (cls.status === 'live') fail(409, 'A aula está em andamento: ajuste a execução pela Central de Comando.', 'class_live');
      }
      const { expectedRevision: _ignored, ...patch } = input;
      const next: DemoClass = { ...cls, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), revision: cls.revision + 1 } as DemoClass;
      next.hasOverride = next.override !== null;
      save({ ...db, classes: db.classes.map((c) => (c.id === id ? next : c)) });
      const { override, ...rest } = next;
      return delay({ ...rest, hasOverride: override !== null });
    },
    makeMainProgram: async (id) => {
      require('program.edit');
      const db = load();
      const target = db.programs.find((p) => p.id === id) ?? fail(404, 'Programação não encontrada.', 'program_not_found');
      const programs = db.programs.map((p) => (p.date !== target.date ? p : { ...p, kind: p.id === id ? 'main' as const : p.kind === 'main' ? 'alternative' as const : p.kind, revision: p.revision + 1 }));
      save({ ...db, programs });
      return delay(programs.find((p) => p.id === id)!);
    },
    activateProgram: async (classId, programId, scope, force) => {
      const db = load();
      const cls = db.classes.find((c) => c.id === classId) ?? fail(404, 'Aula não encontrada.', 'class_not_found');
      const own = cls.coachId !== null && cls.coachId === memberIdForRole[role()];
      if (scope === 'room' || !own) require('class.assign');
      if (programId) {
        const p = db.programs.find((x) => x.id === programId);
        if (!p || p.date !== cls.date) fail(400, 'O treino precisa ser da mesma data da aula.', 'program_date_mismatch');
        if (!can(role(), 'timer.view_drafts') && !isProgramVisible(p!, Date.now())) fail(403, 'Somente treinos publicados podem ser ativados pelo coach.', 'program_not_published');
      }
      if (scope === 'class' && cls.status === 'live' && !force) fail(409, 'A aula está em andamento: confirme a troca da sessão atual.', 'class_live');
      const targets = scope === 'class' ? [cls] : listClasses(cls.date, cls.date).filter((c) => c.roomId === cls.roomId && c.status === 'scheduled').map((c) => (c.id ? load().classes.find((x) => x.id === c.id)! : ensureClass(c.slotId!, c.date)));
      const ids = new Set(targets.map((t) => t.id));
      const fresh = load();
      save({ ...fresh, classes: fresh.classes.map((c) => (ids.has(c.id) ? { ...c, programId, revision: c.revision + 1 } : c)) });
      return delay(load().classes.filter((c) => ids.has(c.id)).map(({ override, hidden: _h, ...c }) => ({ ...c, hasOverride: override !== null })));
    },
    cancelClass: async (classId, mode) => {
      require('class.assign');
      const db = load();
      const cls = db.classes.find((c) => c.id === classId) ?? fail(404, 'Aula não encontrada.', 'class_not_found');
      if (cls.status === 'live' || cls.status === 'done') fail(409, 'Aula em andamento ou realizada não pode ser cancelada nem excluída.', 'class_locked');
      const next: DemoClass = mode === 'restore' ? { ...cls, status: 'scheduled', hidden: false } : { ...cls, status: 'cancelled', hidden: mode === 'remove' };
      save({ ...db, classes: db.classes.map((c) => (c.id === classId ? { ...next, revision: c.revision + 1 } : c)) });
      const { override, hidden: _h, ...rest } = next;
      return delay({ ...rest, hasOverride: override !== null });
    },
    overview: async (date) => {
      const db = load();
      const classes = listClasses(date, date);
      // Presenças reais do Check-in (API local da prévia, quando disponível); nunca inventadas.
      const presences = new Map<string, { presences: number; capacity: number | null }>();
      try {
        const res = await fetch(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/occupancy`, { credentials: 'same-origin' });
        if (res.ok) {
          const records = (await res.json()) as Array<{ kind: string; period: string; startTime: string | null; presences: number | null; capacity: number | null }>;
          for (const r of records) if (r.kind === 'daily' && r.period === date && r.startTime && r.presences !== null) presences.set(r.startTime, { presences: (presences.get(r.startTime)?.presences ?? 0) + r.presences, capacity: r.capacity });
        }
      } catch {
        // sem Check-in disponível: mantém "Não informado"
      }
      const programs = db.programs.filter((p) => p.date === date && p.status !== 'archived');
      const main = programs.find((p) => p.kind === 'main') ?? null;
      const items = classes.map((c) => {
        const checkin = presences.get(c.startTime) ?? null;
        const capacity = c.capacity ?? checkin?.capacity ?? null;
        return { ...c, coachName: db.members.find((m) => m.id === c.coachId)?.displayName ?? null, roomName: DEMO_ROOM.name, capacity, enrolledCount: c.enrolledCount ?? null, presentCount: checkin?.presences ?? null, remaining: capacity !== null && (c.enrolledCount ?? checkin?.presences) != null ? Math.max(0, capacity - (c.enrolledCount ?? checkin!.presences)) : null };
      });
      const count = (s: ClassItem['status']) => items.filter((c) => c.status === s).length;
      return delay({ date, serverNow: Date.now(), mainProgram: main ? { id: main.id, title: main.title, status: main.status, published: isProgramVisible(main, Date.now()), blocks: main.content.blocks.length } : null, programs: programs.map((p) => ({ id: p.id, title: p.title, status: p.status, kind: p.kind })), totals: { scheduled: items.length, live: count('live'), done: count('done'), cancelled: count('cancelled') }, classes: items });
    },
    listAbsences: async () => delay(load().absences ?? []),
    createAbsence: async (input) => {
      require('class.assign');
      if (input.endDate < input.startDate) fail(400, 'Período inválido.', 'invalid_range');
      const db = load();
      const absence: Absence = { ...input, id: uid('abs') };
      save({ ...db, absences: [...(db.absences ?? []), absence] });
      return delay(absence);
    },
    deleteAbsence: async (id) => {
      require('class.assign');
      const db = load();
      save({ ...db, absences: (db.absences ?? []).filter((a) => a.id !== id) });
    },
    previewGrade: async (config) => delay(planGrade(config, { slots: load().slots, absences: load().absences ?? [], holidays: (load().settings.holidays ?? []) as string[] })),
    createGrade: async (config: GradeConfig) => {
      require('class.assign');
      const db = load();
      const plan = planGrade(config, { slots: db.slots, absences: db.absences ?? [], holidays: (db.settings.holidays ?? []) as string[] });
      if (plan.errors.length) fail(400, plan.errors.join(' '), 'invalid_grade');
      const seriesId = plan.newSlots.length ? uid('serie') : null;
      const created: Slot[] = plan.newSlots.map((s) => ({ id: uid('slot'), roomId: config.roomId, weekday: s.weekday, startTime: s.startTime, durationMin: config.durationMin, title: config.title.trim(), defaultCoachId: config.memberId, active: true, startDate: config.startDate, endDate: config.endDate, capacity: config.capacity ?? null, seriesId }));
      save({ ...db, slots: [...db.slots, ...created] });
      return delay({ plan, created, seriesId });
    },
    changeRecurring: async (slotId, date, scope, change) => {
      require('class.assign');
      const db = load();
      const slot = db.slots.find((s) => s.id === slotId) ?? fail(404, 'Horário não encontrado.', 'slot_not_found');
      const today = zonedParts(Date.now()).date;
      if (scope === 'this') {
        const cls = ensureClass(slotId, date);
        if (cls.status === 'live' || cls.status === 'done') fail(409, 'Aula em andamento ou realizada não pode ser alterada.', 'class_locked');
        const fresh = load();
        save({ ...fresh, classes: fresh.classes.map((c) => (c.id === cls.id ? { ...c, ...change, revision: c.revision + 1 } : c)) });
        return delay({ scope });
      }
      const from = scope === 'following' ? date : slot.startDate && slot.startDate > today ? slot.startDate : today;
      if (!slot.startDate || slot.startDate < from) {
        const next: Slot = { ...slot, ...change, id: uid('slot'), startDate: from, seriesId: slot.seriesId ?? slot.id };
        save({ ...db, slots: [...db.slots.map((s) => (s.id === slotId ? { ...s, endDate: addDays(from, -1) } : s)), next] });
      } else {
        save({ ...db, slots: db.slots.map((s) => (s.id === slotId ? { ...s, ...change } : s)) });
      }
      return delay({ scope });
    },
    endRecurring: async (slotId, date, scope) => {
      require('class.assign');
      const db = load();
      const slot = db.slots.find((s) => s.id === slotId) ?? fail(404, 'Horário não encontrado.', 'slot_not_found');
      const from = scope === 'following' ? date : zonedParts(Date.now()).date;
      save({ ...db, slots: db.slots.map((s) => (s.id !== slotId ? s : slot.startDate && slot.startDate >= from ? { ...s, active: false } : { ...s, endDate: addDays(from, -1) })) });
      return delay({ scope });
    },
    listTemplates: async () => {
      require('library.use');
      return delay(load().templates);
    },
    saveTemplate: async (input) => {
      require('library.use');
      const db = load();
      const template: Template = { ...input, id: input.id ?? uid('tpl'), ownerId: actor().userId, updatedAt: new Date().toISOString() };
      save({ ...db, templates: input.id ? db.templates.map((t) => (t.id === input.id ? template : t)) : [...db.templates, template] });
      return delay(template);
    },
    deleteTemplate: async (id) => {
      const db = load();
      save({ ...db, templates: db.templates.filter((t) => t.id !== id) });
    },
    getSettings: async () => delay(load().settings),
    putSetting: async (key, value) => {
      require(key === 'categories' ? 'program.edit' : 'settings.manage');
      const db = load();
      save({ ...db, settings: { ...db.settings, [key]: value } });
    },
    listDevices: async () => delay([{ id: 'dev-demo-tv', roomId: DEMO_ROOM.id, name: 'TV do box (demo)', createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), revokedAt: null }]),
    revokeDevice: async () => fail(400, 'Na demonstração a TV é simulada por outra aba.', 'demo_device'),
    claimPairing: async () => fail(400, 'Pareamento real exige o Worker; na demonstração abra a TV em outra aba.', 'demo_pairing'),
    startPairing: async () => delay({ code: 'DEMO42', expiresAt: new Date(Date.now() + 600_000).toISOString() }),
    pairingStatus: async () => delay({ paired: true, roomId: DEMO_ROOM.id }),
    displayToday: async () => {
      const now = Date.now();
      const today = zonedParts(now).date;
      const db = load();
      const classes = listClasses(today, addDays(today, 1)).map((cls) => {
        let content: ProgramContent | null = null;
        const stored = cls.id ? db.classes.find((c) => c.id === cls.id) : null;
        if (stored) content = effective(stored, true).content;
        else {
          const programs = db.programs.filter((p) => p.date === cls.date && isProgramVisible(p, now));
          if (programs.length === 1) content = publicProgramContent(programs[0].content);
        }
        return { ...cls, content, coachName: db.members.find((m) => m.id === cls.coachId)?.displayName ?? null };
      });
      const relevant = pickRelevantClass(classes.map((c) => ({ ...c, id: c.id ?? `${c.slotId}:${c.date}` })), now);
      return delay({ room: DEMO_ROOM, serverNow: now, today, classes, currentKey: relevant.current?.id ?? null, nextKey: relevant.next?.id ?? null, announcements: db.settings.announcements ?? null, institutional: db.settings.institutional ?? null });
    },
    connectRoom: ({ asDisplay }, listener): RoomConnection => {
      const entry = { listener, asDisplay };
      listeners.add(entry);
      listener.onStatus('online');
      const room = settleRoom(loadRoom(), Date.now());
      queueMicrotask(() => {
        listener.onMessage({ type: 'state', room: asDisplay ? publicRoomView(room) : room, serverNow: Date.now() });
        presence();
      });
      return {
        send: (envelope) => {
          const { room: next, result } = execute(envelope);
          const ack: ServerMessage = { type: 'ack', commandId: envelope.commandId, result, version: next.version };
          queueMicrotask(() => listener.onMessage(ack));
        },
        ping: () => queueMicrotask(() => listener.onMessage({ type: 'pong', t0: Date.now(), serverNow: Date.now() })),
        close: () => {
          listeners.delete(entry);
          presence();
        },
      };
    },
    sendCommand: async (_roomId, envelope) => {
      const { room, result } = execute(envelope);
      return delay({ result, version: room.version, room, serverNow: Date.now() });
    },
  };
}

/** Garante um único principal por data (dados antigos ou duplicados): prefere não arquivado, publicado e mais antigo. */
function normalizeKinds(programs: Program[]): Program[] {
  const rank = (p: Program) => (p.status === 'archived' ? 4 : 0) + (p.status === 'published' ? 0 : 2) + (p.kind === 'main' ? 0 : 1);
  const mainByDate = new Map<string, Program>();
  for (const p of programs) {
    if (p.kind === 'alternative') continue;
    const cur = mainByDate.get(p.date);
    if (!cur || rank(p) < rank(cur)) mainByDate.set(p.date, p);
  }
  return programs.map((p) => ({ ...p, kind: mainByDate.get(p.date) === p ? 'main' : 'alternative' }));
}
