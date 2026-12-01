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
  type ClassItem,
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
}

interface DemoDb {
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
          programs: db.programs.map((p) => ({ ...p, content: programContentSchema.parse(p.content) })),
          classes: db.classes.map((c) => ({ ...c, override: c.override ? programContentSchema.parse(c.override) : null })),
          templates: db.templates.map((t) => ({ ...t, content: programContentSchema.parse(t.content) })),
        };
      } catch {
        // recria
      }
    }
    if (memory) return memory;
    memory = {
      members: DEMO_MEMBERS,
      slots: demoSlots(),
      programs: demoPrograms(),
      classes: [],
      templates: demoTemplates(),
      settings: {
        announcements: [
          { id: 'a1', text: 'Sábado tem Open Box às 09:00 — traga um amigo! (aviso fictício)', active: true },
          { id: 'a2', text: 'Hidrate-se entre os blocos. (aviso fictício)', active: true },
        ],
        institutional: { message: 'Zero3 PRO · treine com intenção.' },
      },
    };
    save(memory);
    return memory;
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
    const program = cls.programId ? db.programs.find((p) => p.id === cls.programId) ?? null : null;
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
    const existing = db.classes.filter((c) => c.date >= from && c.date <= to);
    const taken = new Set(existing.map((c) => `${c.slotId}:${c.date}`));
    const virtual: ClassItem[] = [];
    for (let date = from; date <= to; date = addDays(date, 1)) {
      for (const slot of db.slots) {
        if (!slot.active || slot.weekday !== weekdayOf(date) || taken.has(`${slot.id}:${date}`)) continue;
        virtual.push({ id: null, date, slotId: slot.id, roomId: slot.roomId, startTime: slot.startTime, durationMin: slot.durationMin, title: slot.title, coachId: slot.defaultCoachId, programId: null, hasOverride: false, status: 'scheduled', revision: 0 });
      }
    }
    return [...existing.map(({ override, ...c }) => ({ ...c, hasOverride: override !== null })), ...virtual].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  };

  const ensureClass = (slotId: string, date: string): DemoClass => {
    const db = load();
    const found = db.classes.find((c) => c.slotId === slotId && c.date === date);
    if (found) return found;
    const slot = db.slots.find((s) => s.id === slotId) ?? fail(404, 'Horário não encontrado.', 'slot_not_found');
    const programs = db.programs.filter((p) => p.date === date && p.status !== 'archived');
    const cls: DemoClass = { id: uid('cls'), date, slotId, roomId: slot.roomId, startTime: slot.startTime, durationMin: slot.durationMin, title: slot.title, coachId: slot.defaultCoachId, programId: programs.length === 1 ? programs[0].id : null, hasOverride: false, status: 'scheduled', revision: 1, override: null };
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
      const program: Program = { id: uid('prg'), date: input.date, title: input.title, status: 'draft', publishAt: null, content: input.content, revision: 1, updatedAt: new Date().toISOString(), updatedBy: actor().userId };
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
      const assigning = ['coachId', 'programId', 'status', 'startTime', 'durationMin', 'title'].some((key) => key in input && (input as Record<string, unknown>)[key] !== undefined);
      if (assigning) require('class.assign');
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
