import {
  categoryLabel,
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
  planSeriesUpdate,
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
  type Campaign,
  campaignInputSchema,
  detectVideoLink,
  type AvatarNotice,
  type Occurrence,
  avatarNoticeInputSchema,
  deliveryKey,
  displayStatus as avatarDisplayStatus,
  sanitizeNoticeText,
  targetsDevice,
  OCCURRENCE_VALIDITY_MS,
  playKey,
  type PrRecord,
  type StudentScreen,
  STUDENT_SCREEN_TTL_MS,
  canDeleteComment,
  kgToGrams,
  prInputSchema,
  studentScreenSchema,
} from '@workspace/timer-engine';
import { DEMO_MEMBERS, DEMO_ROOM, DEMO_ROOMS, demoPrograms, demoSlots, demoSlotsRoom2, demoTemplates } from './demo-seed';
import {
  TimerApiError,
  type Absence,
  type AccessRequest,
  type FutureClasses,
  type AuditEntry,
  type ClassItem,
  type ClassNote,
  type CampaignLogEntry,
  type AvatarLogRow,
  type OverrideOutcome,
  type GradeConfig,
  type Member,
  type Program,
  type RoomConnection,
  type RoomListener,
  type Slot,
  type Template,
  type TimerBackend,
  type TimerSettings,
  type Student,
  type StudentGroup,
  type StudentWorkout,
  type LibraryVideo,
  type WorkoutComment,
  type WorkoutVideo,
  type WorkoutAssignment,
  type WorkoutStatus,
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
  students?: Student[];
  studentGroups?: StudentGroup[];
  videoLibrary?: LibraryVideo[];
  workoutComments?: Array<Omit<WorkoutComment, 'mine' | 'canDelete'> & { assignmentId: string; authorId: string }>;
  prs?: Array<PrRecord & { studentId: string }>;
  screens?: Array<{ id: string; token: string; studentId: string; state: StudentScreen; version: number; offset: number; expiresAt: string; closedAt: string | null }>;
  workouts?: Array<Omit<WorkoutAssignment, 'recipients' | 'commentCount'> & { recipients: Array<{ studentId: string; doneAt: string | null; comment: string | null }> }>;
  displayLinks?: Record<string, { version: number; active: boolean; updatedAt: string }>;
  avatarEnabled?: boolean;
  avatarNotices?: AvatarNotice[];
  avatarSends?: Occurrence[];
  avatarLog?: AvatarLogRow[];
  campaigns?: Campaign[];
  campaignLog?: Array<CampaignLogEntry & { campaignId: string; playKey: string }>;
  absences?: Absence[];
  notes?: ClassNote[];
  audit?: AuditEntry[];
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
/** Token fictício da demonstração (formato igual ao real; não é segredo). */
const demoLinkToken = (roomId: string, version: number) => `${version}.${(`demo${roomId}`.replace(/[^A-Za-z0-9]/g, '') + 'x'.repeat(43)).slice(0, 43)}`;
const demoLinkView = (db: { displayLinks?: Record<string, { version: number; active: boolean; updatedAt: string }> }, roomId: string) => {
  const room = DEMO_ROOMS.find((r) => r.id === roomId) ?? DEMO_ROOM;
  const st = db.displayLinks?.[room.id] ?? { version: 1, active: true, updatedAt: new Date().toISOString() };
  return { roomId: room.id, roomName: room.name, active: st.active, version: st.version, updatedAt: st.updatedAt, path: `/demo/tv?sala=${encodeURIComponent(room.id)}#tv=${demoLinkToken(room.id, st.version)}` };
};
const uid = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

export function createDemoTimerBackend(): TimerBackend {
  let memory: DemoDb | null = null;
  const memoryRooms = new Map<string, RoomState>();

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
          notes: db.notes ?? [],
          audit: db.audit ?? [],
          slots: db.slots.some((x) => x.roomId !== DEMO_ROOM.id) ? db.slots : [...db.slots, ...demoSlotsRoom2()],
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
      notes: [],
      audit: [],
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
  const listeners = new Set<{ listener: RoomListener; asDisplay: boolean; roomId: string }>();
  const roomKey = (roomId: string) => (roomId === DEMO_ROOM.id ? ROOM_KEY : `${ROOM_KEY}:${roomId}`);
  const roomById = (roomId: string) => DEMO_ROOMS.find((r) => r.id === roomId) ?? fail(404, 'Sala não encontrada.', 'room_not_found');

  // Cada sala tem o próprio estado (como um Durable Object por sala): nada é compartilhado.
  const loadRoom = (roomId: string): RoomState => {
    const raw = safeGet(roomKey(roomId));
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as RoomState;
        return { ...parsed, suspended: parsed.suspended ?? null };
      } catch {
        // recria
      }
    }
    const room = roomById(roomId);
    return memoryRooms.get(roomId) ?? initialRoom(room.id, room.name, Date.now());
  };
  const saveRoom = (room: RoomState) => {
    memoryRooms.set(room.roomId, room);
    safeSet(roomKey(room.roomId), JSON.stringify(room));
  };
  const emitLocal = (room: RoomState) => {
    for (const { listener, asDisplay, roomId } of listeners) {
      if (roomId !== room.roomId) continue;
      listener.onMessage({ type: 'state', room: asDisplay ? publicRoomView(room) : room, serverNow: Date.now() });
    }
  };
  channel?.addEventListener('message', (event: MessageEvent<{ type: 'state'; room: RoomState }>) => {
    if (event.data?.type === 'state') emitLocal(event.data.room);
  });
  const presence = (roomId: string) => {
    const inRoom = [...listeners].filter((l) => l.roomId === roomId);
    const displays = inRoom.filter((l) => l.asDisplay).length;
    for (const { listener } of inRoom) listener.onMessage({ type: 'presence', controllers: inRoom.length - displays, displays });
  };
  /** Registro de ação do admin (muta o db em memória; o chamador salva). */
  const avatarLogUser = (db: DemoDb, noticeId: string, event: AvatarLogRow['event'], detail: string | null = null, occurrenceKey: string | null = null) => {
    db.avatarLog = [...(db.avatarLog ?? []), { id: uid('alog'), noticeId, occurrenceKey, roomId: null, deviceId: null, event, actorKind: 'user' as const, actorName: actor().name, detail, createdAt: new Date().toISOString() }].slice(-500);
  };
  const audit = (entry: Omit<AuditEntry, 'id' | 'createdAt' | 'before' | 'after' | 'roomId' | 'classDate' | 'classIds' | 'actorId' | 'actorName'> & Partial<AuditEntry>) => {
    const db = load();
    const who = actor();
    const row: AuditEntry = { id: uid('aud'), createdAt: new Date().toISOString(), actorId: who.userId, actorName: who.name, roomId: null, classDate: null, classIds: [], before: null, after: null, ...entry };
    save({ ...db, audit: [row, ...(db.audit ?? [])].slice(0, 500) });
  };

  const effective = (cls: DemoClass, publicOnly: boolean) => {
    const db = load();
    // Sem vínculo explícito: treino PRINCIPAL da data (como o servidor), só no modo automático.
    const program = cls.programId
      ? db.programs.find((p) => p.id === cls.programId) ?? null
      : db.settings.workout_link === 'manual' ? null : db.programs.find((p) => p.date === cls.date && p.kind === 'main' && p.status !== 'archived' && (isProgramVisible(p, Date.now()) || (can(role(), 'timer.view_drafts') && !publicOnly))) ?? null;
    const published = program ? isProgramVisible(program, Date.now()) : false;
    const allowed = published || (can(role(), 'timer.view_drafts') && !publicOnly);
    let content: ProgramContent | null = null;
    let source: 'override' | 'program' | 'none' = 'none';
    const fromLibrary = !!cls.override && !program && cls.override.sources.length > 0;
    if ((allowed || fromLibrary) && cls.override) {
      content = cls.override;
      source = 'override';
    } else if (allowed && program) {
      content = program.content;
      source = 'program';
    }
    if (content && publicOnly) content = publicProgramContent(content);
    return { content, source, program };
  };

  const resolveClassIn = (roomId: string) => (classId: string): ResolvedClass | null => {
    const db = load();
    const cls = db.classes.find((c) => c.id === classId);
    if (!cls || cls.roomId !== roomId) return null;
    const { content } = effective(cls, false);
    if (!content?.blocks.length) return null;
    const coach = db.members.find((m) => m.id === cls.coachId);
    return { classInstanceId: cls.id, title: `${cls.startTime} · ${cls.label || cls.title}`, coachName: coach?.displayName ?? null, assignedUserId: coach ? `email:${coach.email}` : null, content, contentRevision: cls.revision };
  };

  const execute = (roomId: string, envelope: CommandEnvelope) => {
    const before = settleRoom(loadRoom(roomId), Date.now());
    const { room, result } = applyRoomCommand(before, envelope, actor(), { now: Date.now(), newId: () => crypto.randomUUID(), resolveClass: resolveClassIn(roomId) });
    if (result.ok && result.code !== 'duplicate') {
      saveRoom(room);
      auditCommand(envelope, before, room);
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

  /** Mesmo registro do servidor (room-do.ts → auditCommand). */
  const auditCommand = (envelope: CommandEnvelope, before: RoomState, after: RoomState) => {
    const cmd = envelope.command;
    const session = after.session;
    const base = { roomId: after.roomId, classIds: session?.classInstanceId ? [session.classInstanceId] : [] };
    if (cmd.type === 'oneShot' && cmd.kind === 'notice') {
      audit({ ...base, action: 'tv.notice', summary: cmd.noticeId ? `Aviso cadastrado exibido na TV (${cmd.noticeId})` : `Aviso rápido na TV: ${[cmd.title, cmd.message].filter(Boolean).join(' — ')}`, after: { noticeId: cmd.noticeId ?? null, title: cmd.title ?? null, message: cmd.message ?? null } });
    } else if (cmd.type === 'session.updateBlock') {
      const prev = before.session?.content.blocks.find((b) => b.id === cmd.blockId);
      audit({ ...base, action: 'session.edit', summary: `Etapa “${prev?.name || prev?.category || cmd.blockId}” alterada ao vivo (${Object.keys(cmd.patch).join(', ')}) — só nesta sessão`, before: prev ? Object.fromEntries(Object.keys(cmd.patch).map((k) => [k, (prev as Record<string, unknown>)[k]])) : null, after: cmd.patch });
    } else if (cmd.type === 'clock.setTime') {
      const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
      audit({ ...base, action: 'session.adjust', summary: `Tempo da etapa editado ao vivo para ${mmss(cmd.valueMs)}${cmd.futureMs ? ` (próximos intervalos: ${mmss(cmd.futureMs)})` : ''} — só nesta sessão`, after: { valueMs: cmd.valueMs, futureMs: cmd.futureMs ?? null } });
    } else if (cmd.type === 'clock.adjust') {
      audit({ ...base, action: 'session.adjust', summary: `Tempo da etapa ajustado ao vivo em ${cmd.deltaMs > 0 ? '+' : '−'}${Math.round(Math.abs(cmd.deltaMs) / 1000)} s — só nesta sessão`, after: { deltaMs: cmd.deltaMs } });
    } else if (cmd.type === 'session.loadQuick' && before.session && before.session.id !== session?.id && (before.session.clock.status === 'running' || before.session.clock.status === 'paused')) {
      audit({ ...base, classIds: before.session.classInstanceId ? [before.session.classInstanceId] : [], action: 'session.quick', summary: cmd.suspend ? `Cronômetro rápido assumiu a TV; “${before.session.title}” pausada e guardada` : `Cronômetro rápido substituiu “${before.session.title}”` });
    } else if (cmd.type === 'session.resumeSuspended' || cmd.type === 'session.discardSuspended') {
      const stash = before.suspended;
      audit({ ...base, classIds: stash?.classInstanceId ? [stash.classInstanceId] : [], action: cmd.type === 'session.resumeSuspended' ? 'session.resume' : 'session.discard', summary: cmd.type === 'session.resumeSuspended' ? `Aula “${stash?.title ?? ''}” retomada do ponto guardado` : `Aula guardada “${stash?.title ?? ''}” descartada` });
    }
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
    return [...existing.map(({ override, hidden: _h, ...c }) => ({ ...c, hasOverride: override !== null, overrideByName: override ? c.overrideByName ?? null : null, overrideAt: override ? c.overrideAt ?? null : null })), ...virtual].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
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

  // ---- alunos (demonstração): a "aluna logada" do app do aluno é sempre a primeira aluna fictícia.
  const demoToday = () => zonedParts(Date.now()).date;
  const commentsView = (db: DemoDb, id: string, as: 'staff' | 'student'): WorkoutComment[] => {
    const viewer = as === 'student' ? db.students![0]!.id : 'staff-demo';
    const now = Date.now();
    return (db.workoutComments ?? []).filter((c) => c.assignmentId === id).map(({ assignmentId: _a, authorId, ...c }) => ({ ...c, mine: authorId === viewer, canDelete: canDeleteComment({ viewer: as, mine: authorId === viewer, createdAt: c.createdAt, now }) }));
  };
  const prsOf = (db: DemoDb): PrRecord[] => {
    const sid = db.students![0]!.id;
    return (db.prs ?? []).filter((p) => p.studentId === sid).map(({ studentId: _s, ...p }) => p).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  };
  const activeScreen = (db: DemoDb) => (db.screens ?? []).find((x) => !x.closedAt && Date.parse(x.expiresAt) > Date.now() && x.studentId === db.students![0]!.id) ?? null;
  const screenView = (x: NonNullable<DemoDb['screens']>[number]) => ({ id: x.id, version: x.version, expiresAt: x.expiresAt, path: `/demo/tv/aluno?tela=${encodeURIComponent(x.id)}#t=${x.token}` });
  const wStatus = (date: string, doneAt: string | null): WorkoutStatus => (doneAt ? 'done' : date < demoToday() ? 'missed' : 'pending');
  const studentsDb = () => {
    const db = load();
    if (db.students) return db.prs ? db : seedPrs(db);
    const students: Student[] = [
      { id: 'stu-bia', displayName: 'Bia Souza (demo)', email: 'bia@exemplo.invalid', active: true, linked: true, groupIds: ['grp-rx'], createdAt: new Date().toISOString() },
      { id: 'stu-caio', displayName: 'Caio Lima (demo)', email: 'caio@exemplo.invalid', active: true, linked: false, groupIds: ['grp-rx', 'grp-ini'], createdAt: new Date().toISOString() },
      { id: 'stu-duda', displayName: 'Duda Reis (demo)', email: 'duda@exemplo.invalid', active: true, linked: true, groupIds: ['grp-ini'], createdAt: new Date().toISOString() },
    ];
    const studentGroups: StudentGroup[] = [
      { id: 'grp-rx', name: 'RX', active: true, studentIds: ['stu-bia', 'stu-caio'] },
      { id: 'grp-ini', name: 'Iniciantes', active: true, studentIds: ['stu-caio', 'stu-duda'] },
    ];
    const content = db.templates[0]?.content ? publicProgramContent(db.templates[0].content) : null;
    const firstBlock = content?.blocks[0];
    const videoLibrary: LibraryVideo[] = [
      { id: 'vid-snatch', title: 'SNATCH', url: 'https://www.youtube.com/watch?v=exemplo-demo', active: true, createdAt: new Date().toISOString() },
      { id: 'vid-thruster', title: 'THRUSTER', url: 'https://www.youtube.com/watch?v=exemplo-demo-2', active: true, createdAt: new Date().toISOString() },
    ];
    const demoVideos: WorkoutVideo[] = [
      { title: 'SNATCH', url: videoLibrary[0]!.url, blockId: null, blockLabel: null },
      ...(firstBlock ? [{ title: 'THRUSTER', url: videoLibrary[1]!.url, blockId: firstBlock.id, blockLabel: firstBlock.name.trim() || categoryLabel(firstBlock) }] : []),
    ];
    // Treino de hoje com força em % (mostra as cargas sugeridas pelo PR da aluna).
    const todayContent = content ? programContentSchema.parse({ ...content, blocks: [
      { id: 'demo-forca', category: 'forca', name: 'Back Squat', description: 'Back Squat 5 x 3 @ 65–80%\n2 min entre as séries', timer: { format: 'emom', intervalSec: 120, intervals: 5, labels: [] }, loadSequence: [65, 70, 75, 75, 80].map((percent) => ({ percent, reps: '3' })) },
      ...content.blocks,
    ] }) : null;
    const mk = (d: number, title: string, targetType: 'student' | 'group', targetId: string, targetName: string, ids: string[], done: string[]) => ({
      id: uid('wod'), date: addDays(demoToday(), d), title, notes: d === 0 ? 'Aqueça bem os ombros antes.' : '', content: d === 0 ? todayContent : content, targetType, targetId, targetName,
      status: 'active' as const, createdByName: 'Coach Ana (demo)', createdAt: new Date().toISOString(), videos: d === 0 ? demoVideos : [],
      recipients: ids.map((studentId) => ({ studentId, doneAt: done.includes(studentId) ? new Date().toISOString() : null, comment: null })),
    });
    const workouts = [
      mk(0, 'WOD do dia', 'group', 'grp-rx', 'RX', ['stu-bia', 'stu-caio'], []),
      mk(-1, 'Força + condicionamento', 'group', 'grp-rx', 'RX', ['stu-bia', 'stu-caio'], ['stu-bia']),
      mk(-2, 'Mobilidade', 'student', 'stu-bia', 'Bia Souza (demo)', ['stu-bia'], []),
      mk(-1, 'Técnica de agachamento', 'group', 'grp-ini', 'Iniciantes', ['stu-caio', 'stu-duda'], ['stu-duda']),
      mk(2, 'Endurance (escalado)', 'group', 'grp-rx', 'RX', ['stu-bia', 'stu-caio'], []),
    ];
    const workoutComments = [
      { id: uid('cmt'), assignmentId: workouts[0]!.id, authorKind: 'staff' as const, authorId: 'staff-demo', authorName: 'Coach Ana (demo)', blockId: null, blockLabel: null, text: 'Hoje o foco é ritmo constante. Não comecem rápido demais!', createdAt: new Date().toISOString() },
      ...(firstBlock ? [{ id: uid('cmt'), assignmentId: workouts[0]!.id, authorKind: 'student' as const, authorId: 'stu-caio', authorName: 'Caio Lima (demo)', blockId: firstBlock.id, blockLabel: firstBlock.name.trim() || categoryLabel(firstBlock), text: 'Posso trocar por uma variação mais leve?', createdAt: new Date().toISOString() }] : []),
    ];
    const next = { ...db, students, studentGroups, workouts, videoLibrary, workoutComments };
    return seedPrs(next);
  };
  /** PRs fictícios da aluna da prévia (uma vez por navegador). */
  const seedPrs = (db: DemoDb): DemoDb => {
    const day = (n: number) => addDays(demoToday(), n);
    const rec = (movementId: string, kg: number | null, reps: number, d: number) => ({ id: uid('pr'), studentId: 'stu-bia', movementId, loadG: kg === null ? null : kgToGrams(kg), reps, date: day(d), note: '', createdAt: new Date().toISOString() });
    const prs = [
      rec('back-squat', 90, 1, -60), rec('back-squat', 100, 1, -12), rec('back-squat', 85, 3, -30),
      rec('snatch', 55, 1, -45), rec('snatch', 60, 1, -8), rec('clean', 75, 1, -20), rec('clean-and-jerk', 72.5, 1, -20),
      rec('deadlift', 120, 1, -15), rec('push-press', 55, 1, -25), rec('pull-up', null, 14, -10), rec('double-under', null, 60, -5),
    ];
    const next = { ...db, prs };
    save(next);
    return next;
  };
  const studentsWithGroups = (db: DemoDb) => (db.students ?? []).map((s) => ({ ...s, groupIds: (db.studentGroups ?? []).filter((g) => g.studentIds.includes(s.id)).map((g) => g.id) }));
  const commentCount = (db: DemoDb, id: string) => (db.workoutComments ?? []).filter((c) => c.assignmentId === id).length;
  const viewWorkouts = (db: DemoDb): WorkoutAssignment[] => (db.workouts ?? []).map((w) => ({
    ...w, videos: w.videos ?? [], commentCount: commentCount(db, w.id), recipients: w.recipients.map((r) => ({ ...r, name: db.students?.find((s) => s.id === r.studentId)?.displayName ?? '—', status: wStatus(w.date, r.doneAt) })),
  }));
  const studentView = (db: DemoDb, studentId: string): StudentWorkout[] => (db.workouts ?? [])
    .filter((w) => w.status === 'active')
    .flatMap((w) => w.recipients.filter((r) => r.studentId === studentId).map((r) => ({
      id: w.id, date: w.date, title: w.title, notes: w.notes, content: w.content, targetName: w.targetName, createdByName: w.createdByName,
      status: wStatus(w.date, r.doneAt), doneAt: r.doneAt, comment: r.comment, canMark: w.date === demoToday(),
      videos: w.videos ?? [], commentCount: commentCount(db, w.id),
    })))
    .sort((a, b) => b.date.localeCompare(a.date));

  return {
    kind: 'demo',
    listStudents: async () => {
      require('students.manage');
      return delay(studentsWithGroups(studentsDb()));
    },
    saveStudent: async ({ id, groupIds, ...input }) => {
      require('students.manage');
      const db = studentsDb();
      const email = input.email.trim().toLowerCase();
      if ((db.students ?? []).some((s) => s.email === email && s.id !== id)) fail(409, 'Já existe um aluno com este e-mail.', 'student_email_taken');
      const sid = id ?? uid('stu');
      const prev = db.students?.find((s) => s.id === sid);
      const student: Student = { id: sid, displayName: input.displayName.trim(), email, active: input.active, linked: prev?.linked && prev.email === email ? true : false, groupIds, createdAt: prev?.createdAt ?? new Date().toISOString() };
      const studentGroups = (db.studentGroups ?? []).map((g) => ({ ...g, studentIds: groupIds.includes(g.id) ? [...new Set([...g.studentIds, sid])] : g.studentIds.filter((x) => x !== sid) }));
      const next = { ...db, studentGroups, students: prev ? db.students!.map((s) => (s.id === sid ? student : s)) : [...(db.students ?? []), student] };
      save(next);
      return delay(studentsWithGroups(next).find((s) => s.id === sid)!);
    },
    createStudentAccess: async (id, input) => {
      // Prévia local: não existe login de verdade; só marca o aluno como "conta ativa".
      require('students.manage');
      const db = studentsDb();
      const student = db.students?.find((s) => s.id === id) ?? fail(404, 'Aluno não encontrado.', 'student_not_found');
      if (!student.active) fail(409, 'Ative o aluno antes de criar o acesso.', 'student_inactive');
      if (input.password.length < 8) fail(400, 'A senha precisa de pelo menos 8 caracteres.', 'invalid_request');
      const created = !student.linked;
      save({ ...db, students: db.students!.map((s) => (s.id === id ? { ...s, linked: true } : s)) });
      return delay({ created, login: student.email, username: input.username ?? null });
    },
    listStudentGroups: async () => {
      require('students.manage');
      return delay(studentsDb().studentGroups ?? []);
    },
    saveStudentGroup: async ({ id, ...input }) => {
      require('students.manage');
      const db = studentsDb();
      const group: StudentGroup = { id: id ?? uid('grp'), name: input.name.trim(), active: input.active, studentIds: [...new Set(input.studentIds)] };
      save({ ...db, studentGroups: id ? (db.studentGroups ?? []).map((g) => (g.id === id ? group : g)) : [...(db.studentGroups ?? []), group] });
      return delay(group);
    },
    listWorkouts: async (from, to) => {
      require('students.manage');
      return delay(viewWorkouts(studentsDb()).filter((w) => w.date >= from && w.date <= to).sort((a, b) => b.date.localeCompare(a.date)));
    },
    createWorkout: async (input) => {
      require('students.manage');
      const db = studentsDb();
      let ids: string[];
      let targetName: string;
      if (input.targetType === 'student') {
        const s = db.students?.find((x) => x.id === input.targetId && x.active) ?? fail(404, 'Aluno não encontrado ou inativo.', 'student_not_found');
        ids = [s.id];
        targetName = s.displayName;
      } else {
        const g = db.studentGroups?.find((x) => x.id === input.targetId && x.active) ?? fail(404, 'Grupo não encontrado ou inativo.', 'group_not_found');
        ids = g.studentIds.filter((x) => db.students?.find((s) => s.id === x)?.active);
        if (!ids.length) fail(400, 'O grupo não tem alunos ativos.', 'group_empty');
        targetName = g.name;
      }
      const pc = input.content ? publicProgramContent(input.content) : null;
      const videos: WorkoutVideo[] = input.videos.map((v) => {
        const b = v.blockId ? pc?.blocks.find((x) => x.id === v.blockId) : undefined;
        return { title: v.title, url: v.url, blockId: b ? b.id : null, blockLabel: b ? b.name.trim() || categoryLabel(b) : null };
      });
      const w = { ...input, videos, id: uid('wod'), content: pc, targetName, status: 'active' as const, createdByName: actor().name, createdAt: new Date().toISOString(), recipients: ids.map((studentId) => ({ studentId, doneAt: null, comment: null })) };
      const next = { ...db, workouts: [w, ...(db.workouts ?? [])] };
      save(next);
      return delay(viewWorkouts(next).find((x) => x.id === w.id)!);
    },
    cancelWorkout: async (id) => {
      require('students.manage');
      const db = studentsDb();
      save({ ...db, workouts: (db.workouts ?? []).map((w) => (w.id === id ? { ...w, status: 'cancelled' as const } : w)) });
    },
    studentMe: async () => {
      const db = studentsDb();
      const s = db.students![0]!;
      return delay({ id: s.id, name: s.displayName, email: s.email, groups: (db.studentGroups ?? []).filter((g) => g.studentIds.includes(s.id)).map((g) => g.name), today: demoToday() });
    },
    changeStudentPassword: async (password) => {
      if (password.length < 8) throw new Error('A senha precisa de pelo menos 8 caracteres.');
      return delay({ changed: true });
    },
    studentWorkouts: async (from, to) => {
      const db = studentsDb();
      return delay(studentView(db, db.students![0]!.id).filter((w) => w.date >= from && w.date <= to));
    },
    markStudentWorkout: async (id, done, comment) => {
      const db = studentsDb();
      const sid = db.students![0]!.id;
      const w = db.workouts?.find((x) => x.id === id) ?? fail(404, 'Treino não encontrado.', 'workout_not_found');
      if (w.date !== demoToday()) fail(409, 'Só dá para marcar o treino no próprio dia.', 'workout_day_closed');
      const next = { ...db, workouts: db.workouts!.map((x) => (x.id !== id ? x : { ...x, recipients: x.recipients.map((r) => (r.studentId === sid ? { ...r, doneAt: done ? new Date().toISOString() : null, comment: done ? comment : null } : r)) })) };
      save(next);
      return delay(studentView(next, sid).find((x) => x.id === id)!);
    },
    listVideos: async () => {
      require('students.manage');
      return delay(studentsDb().videoLibrary ?? []);
    },
    saveVideo: async ({ id, ...input }) => {
      require('students.manage');
      const db = studentsDb();
      const title = input.title.trim();
      if (!/^https:\/\//i.test(input.url.trim())) fail(400, 'Use um link https.', 'invalid_request');
      if ((db.videoLibrary ?? []).some((v) => v.title.toLowerCase() === title.toLowerCase() && v.id !== id)) fail(409, 'Já existe um vídeo com este título na biblioteca.', 'video_title_taken');
      const prev = db.videoLibrary?.find((v) => v.id === id);
      const video: LibraryVideo = { id: id ?? uid('vid'), title, url: input.url.trim(), active: input.active, createdAt: prev?.createdAt ?? new Date().toISOString() };
      save({ ...db, videoLibrary: prev ? db.videoLibrary!.map((v) => (v.id === id ? video : v)) : [...(db.videoLibrary ?? []), video] });
      return delay(video);
    },
    listWorkoutComments: async (id, as) => {
      const db = studentsDb();
      return delay(commentsView(db, id, as));
    },
    deleteWorkoutComment: async (id, as, commentId) => {
      const db = studentsDb();
      const c = (db.workoutComments ?? []).find((x) => x.id === commentId && x.assignmentId === id) ?? fail(404, 'Comentário não encontrado.', 'comment_not_found');
      const viewer = as === 'student' ? db.students![0]!.id : 'staff-demo';
      if (as === 'staff') require('students.manage');
      if (!canDeleteComment({ viewer: as, mine: c.authorId === viewer, createdAt: c.createdAt, now: Date.now() })) {
        fail(403, c.authorId === viewer ? 'Passaram os 10 minutos para apagar este comentário.' : 'Você só pode apagar os seus comentários.', 'comment_delete_forbidden');
      }
      const next = { ...db, workoutComments: (db.workoutComments ?? []).filter((x) => x.id !== commentId) };
      save(next);
      return delay(commentsView(next, id, as));
    },
    studentPrs: async () => {
      const db = studentsDb();
      return delay(prsOf(db));
    },
    addStudentPr: async (input) => {
      const db = studentsDb();
      const parsed = prInputSchema.safeParse(input);
      if (!parsed.success) fail(400, parsed.error!.issues[0]?.message ?? 'Dados inválidos.', 'invalid_request');
      const v = parsed.data!;
      if (v.date > demoToday()) fail(400, 'A data do PR não pode ser no futuro.', 'invalid_date');
      const rec = { id: uid('pr'), studentId: db.students![0]!.id, movementId: v.movementId, loadG: v.loadKg === null ? null : kgToGrams(v.loadKg), reps: v.reps, date: v.date, note: v.note, createdAt: new Date().toISOString() };
      const next = { ...db, prs: [rec, ...(db.prs ?? [])] };
      save(next);
      return delay(prsOf(next));
    },
    deleteStudentPr: async (id) => {
      const db = studentsDb();
      if (!(db.prs ?? []).some((p) => p.id === id)) fail(404, 'Registro de PR não encontrado.', 'pr_not_found');
      const next = { ...db, prs: (db.prs ?? []).filter((p) => p.id !== id) };
      save(next);
      return delay(prsOf(next));
    },
    studentScreen: async () => {
      const s = activeScreen(studentsDb());
      return delay(s ? screenView(s) : null);
    },
    openStudentScreen: async (state, clientNow) => {
      const db = studentsDb();
      const parsed = studentScreenSchema.safeParse(state);
      if (!parsed.success) fail(400, 'Estado do cronômetro inválido.', 'invalid_screen_state');
      const now = new Date().toISOString();
      const screen = { id: uid('tela'), token: Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b % 64]).join('').slice(0, 43), studentId: db.students![0]!.id, state: parsed.data!, version: 1, offset: Date.now() - clientNow, expiresAt: new Date(Date.now() + STUDENT_SCREEN_TTL_MS).toISOString(), closedAt: null };
      save({ ...db, screens: [...(db.screens ?? []).map((x) => (x.closedAt ? x : { ...x, closedAt: now })), screen] });
      return delay(screenView(screen));
    },
    updateStudentScreen: async (state, clientNow) => {
      const db = studentsDb();
      const cur = activeScreen(db) ?? fail(410, 'O link da TV expirou ou foi encerrado. Gere outro.', 'screen_expired');
      const parsed = studentScreenSchema.safeParse(state);
      if (!parsed.success) fail(400, 'Estado do cronômetro inválido.', 'invalid_screen_state');
      const next = { ...cur, state: parsed.data!, version: cur.version + 1, offset: Date.now() - clientNow };
      save({ ...db, screens: (db.screens ?? []).map((x) => (x.id === cur.id ? next : x)) });
      return delay(screenView(next));
    },
    closeStudentScreen: async () => {
      const db = studentsDb();
      const now = new Date().toISOString();
      save({ ...db, screens: (db.screens ?? []).map((x) => (x.closedAt ? x : { ...x, closedAt: now })) });
    },
    viewStudentScreen: async (id, token, since) => {
      const db = studentsDb();
      const s = (db.screens ?? []).find((x) => x.id === id && x.token === token) ?? fail(404, 'Link de TV inválido.', 'screen_invalid');
      if (s.closedAt) fail(410, 'O aluno encerrou esta tela.', 'screen_closed');
      if (Date.parse(s.expiresAt) <= Date.now()) fail(410, 'Este link de TV expirou (vale 3 horas).', 'screen_expired');
      const base = { version: s.version, serverNow: Date.now(), expiresAt: s.expiresAt, clientOffsetMs: s.offset };
      if (since === s.version) return delay({ ...base, unchanged: true });
      const owner = db.students!.find((x) => x.id === s.studentId)?.displayName.split(/\s+/)[0] ?? '';
      return delay({ ...base, unchanged: false, ownerName: owner, state: s.state });
    },
    addWorkoutComment: async (id, as, input) => {
      const db = studentsDb();
      const w = db.workouts?.find((x) => x.id === id && x.status === 'active') ?? fail(404, 'Treino não encontrado.', 'workout_not_found');
      const text = input.text.trim();
      if (!text) fail(400, 'Escreva o comentário.', 'invalid_request');
      const b = input.blockId ? w.content?.blocks.find((x) => x.id === input.blockId) ?? fail(400, 'Etapa não encontrada neste treino.', 'block_not_found') : null;
      const s = db.students![0]!;
      const author = as === 'student' ? { authorKind: 'student' as const, authorId: s.id, authorName: s.displayName } : { authorKind: 'staff' as const, authorId: 'staff-demo', authorName: actor().name ?? 'Equipe Zero3' };
      const c = { id: uid('cmt'), assignmentId: id, ...author, blockId: b ? b.id : null, blockLabel: b ? b.name.trim() || categoryLabel(b) : null, text: text.slice(0, 500), createdAt: new Date().toISOString() };
      const next = { ...db, workoutComments: [...(db.workoutComments ?? []), c] };
      save(next);
      return delay(commentsView(next, id, as));
    },
    me: () => delay({ role: role(), name: actor().name, memberId: memberIdForRole[role()], email: null, permissions: permissionsFor(role()), rooms: DEMO_ROOMS }),
    listMembers: () => delay(load().members),
    saveMember: async (input) => {
      require('members.manage');
      const db = load();
      const member = { ...input, id: input.id ?? uid('mem') } as Member;
      save({ ...db, members: input.id ? db.members.map((m) => (m.id === input.id ? member : m)) : [...db.members, member] });
      return delay(member);
    },
    listAccessRequests: async () => {
      require('members.manage');
      return delay([] as AccessRequest[]);
    },
    approveAccessRequest: async () => fail(400, 'A demonstração não recebe cadastros do Clerk.', 'demo_no_clerk'),
    dismissAccessRequest: async () => fail(400, 'A demonstração não recebe cadastros do Clerk.', 'demo_no_clerk'),
    setMemberAccess: async (memberId, status, confirm) => {
      require('members.manage');
      if (status === 'deleted' && confirm !== 'EXCLUIR') fail(400, 'Confirme a exclusão digitando EXCLUIR.', 'confirmation_required');
      const db = load();
      const member = db.members.find((m) => m.id === memberId) ?? fail(404, 'Profissional não encontrado.', 'member_not_found');
      if (member.accessStatus === 'deleted' && status !== 'deleted') fail(409, 'Profissional excluído não pode ser reativado.', 'member_deleted');
      save({ ...db, members: db.members.map((m) => (m.id === memberId ? { ...m, accessStatus: status, active: status === 'active' } : m)) });
      const today = zonedParts(Date.now()).date;
      const future: FutureClasses | null = status === 'active' ? null : {
        instances: db.classes.filter((c) => c.coachId === memberId && c.date >= today && c.status === 'scheduled' && !c.hidden).map((c) => ({ id: c.id!, date: c.date, startTime: c.startTime, title: c.title })),
        slots: db.slots.filter((x) => x.defaultCoachId === memberId && x.active && (!x.endDate || x.endDate >= today)).map((x) => ({ id: x.id, weekday: x.weekday, startTime: x.startTime, title: x.title })),
      };
      return delay({ memberId, status, future });
    },
    moveClass: async (input) => {
      require('class.assign');
      const base = input.classId ? load().classes.find((c) => c.id === input.classId) : input.slotId ? ensureClass(input.slotId, input.date) : undefined;
      if (!base) fail(404, 'Aula não encontrada.', 'class_not_found');
      if (base!.status !== 'scheduled') fail(409, 'Só aulas agendadas podem ser remarcadas.', 'class_locked');
      const db = load();
      const to: DemoClass = { ...base!, id: uid('cls'), slotId: null, date: input.toDate, startTime: input.toStartTime ?? base!.startTime, roomId: input.toRoomId ?? base!.roomId, durationMin: input.toDurationMin ?? base!.durationMin, revision: 1, movedFromId: base!.id };
      const from: DemoClass = { ...base!, status: 'cancelled', hidden: true, revision: base!.revision + 1 };
      save({ ...db, classes: [...db.classes.map((c) => (c.id === from.id ? from : c)), to] });
      const strip = ({ override, hidden: _h, ...c }: DemoClass): ClassItem => ({ ...c, hasOverride: override !== null });
      return delay({ from: strip(from), to: strip(to) });
    },
    listRooms: () => delay(DEMO_ROOMS),
    saveRoom: async () => fail(400, 'A demonstração possui salas fixas.', 'demo_fixed_room'),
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
      // Nunca sobrescreve: se o destino já tem treino padrão, a cópia entra como opcional (como o servidor).
      const hasMain = db.programs.some((p) => p.date === toDate && p.kind === 'main' && p.status !== 'archived');
      const program: Program = { ...source, id: uid('prg'), date: toDate, kind: hasMain ? 'alternative' : 'main', status: 'draft', publishAt: null, revision: 1, content: { ...source.content, blocks }, updatedAt: new Date().toISOString() };
      save({ ...db, programs: [...db.programs, program] });
      return delay(program);
    },
    copyWeek: async (fromWeekStart, toWeekStart) => {
      require('program.edit');
      const db = load();
      const created: Program[] = [];
      for (const source of db.programs.filter((p) => p.date >= fromWeekStart && p.date <= addDays(fromWeekStart, 6) && p.status !== 'archived')) {
        const offset = Math.round((Date.parse(source.date) - Date.parse(fromWeekStart)) / 86_400_000);
        const date = addDays(toWeekStart, offset);
        const taken = [...db.programs, ...created].some((p) => p.date === date && p.kind === 'main' && p.status !== 'archived');
        created.push({ ...source, id: uid('prg'), date, kind: taken ? 'alternative' : source.kind, status: 'draft', publishAt: null, revision: 1, content: { ...source.content, blocks: source.content.blocks.map((b) => ({ ...b, id: uid('blk') })) } });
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
      // Coach: horário avulso só para ele mesmo, sem treino (como o servidor).
      const ownOnly = !can(role(), 'class.assign');
      if (ownOnly) require('session.control');
      if (ownOnly && !memberIdForRole[role()]) fail(403, 'Seu perfil não pode criar horários.', 'timer_forbidden');
      if (ownOnly) input = { ...input, coachId: memberIdForRole[role()]!, programId: null };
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
      const ownClass = cls.coachId !== null && cls.coachId === memberIdForRole[role()];
      const ownTime = ownClass && can(role(), 'session.control') && cls.status === 'scheduled';
      const assigning = ['coachId', 'programId', 'status', 'startTime', 'durationMin', 'title', 'capacity'].some((key) => key in input && (input as Record<string, unknown>)[key] !== undefined && !(key === 'startTime' && ownTime));
      if (assigning) require('class.assign');
      if (input.enrolledCount !== undefined && !ownClass && !can(role(), 'class.assign')) fail(403, 'Somente o coach da aula ou a gestão pode informar inscritos.', 'timer_forbidden');
      if (input.label !== undefined && !(ownClass && can(role(), 'session.control')) && !can(role(), 'class.assign')) fail(403, 'Somente o coach da aula ou a gestão pode editar a descrição do horário.', 'timer_forbidden');
      if (input.label !== undefined) input = { ...input, label: input.label && input.label.trim() ? input.label.trim().slice(0, 40) : null };
      if (input.override !== undefined) {
        const own = cls.coachId !== null && cls.coachId === memberIdForRole[role()];
        if (!can(role(), 'class.edit_any') && !(own && can(role(), 'class.edit_own'))) fail(403, 'Você só pode adaptar as suas próprias aulas.', 'timer_forbidden');
        if (cls.status === 'live') fail(409, 'A aula está em andamento: ajuste a execução pela Central de Comando.', 'class_live');
      }
      const { expectedRevision: _ignored, ...patch } = input;
      const before = input.override !== undefined ? effective(cls, false).content : null;
      const next: DemoClass = { ...cls, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), revision: cls.revision + 1 } as DemoClass;
      next.hasOverride = next.override !== null;
      if (input.override !== undefined) {
        next.overrideByName = input.override ? actor().name : null;
        next.overrideAt = input.override ? new Date().toISOString() : null;
      }
      save({ ...db, classes: db.classes.map((c) => (c.id === id ? next : c)) });
      if (input.override !== undefined) {
        audit({ roomId: cls.roomId, classDate: cls.date, classIds: [cls.id], action: 'class.steps', summary: `${cls.startTime}: ${input.override === null ? 'voltou ao treino do dia' : describeChange(before, input.override)}` });
      }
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
        // Treino de outro dia é permitido (29/12/2026); a confirmação da troca fica na tela.
        if (!p || p.status === 'archived') fail(400, 'Treino não encontrado ou arquivado.', 'program_not_found');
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
      audit({ roomId: cls.roomId, classDate: cls.date, classIds: [cls.id], action: `class.${mode}`, summary: `${cls.startTime} · ${cls.title}: ${{ cancel: 'cancelada', remove: 'excluída neste dia', restore: 'restaurada' }[mode]}`, before: { status: cls.status }, after: { status: next.status } });
      const { override, hidden: _h, ...rest } = next;
      return delay({ ...rest, hasOverride: override !== null });
    },
    applyClassOverride: async ({ date, targets, content }) => {
      if (!can(role(), 'class.edit_any') && !can(role(), 'class.edit_own')) fail(403, 'Sem permissão para editar etapas.', 'timer_forbidden');
      const parsed = programContentSchema.parse(content);
      const outcomes: OverrideOutcome[] = [];
      const changed: string[] = [];
      let firstBefore: ProgramContent | null = null;
      const me = memberIdForRole[role()];
      for (const target of targets) {
        const found = target.classId ? load().classes.find((c) => c.id === target.classId) : target.slotId ? ensureClass(target.slotId, date) : null;
        if (!found) {
          outcomes.push({ classId: target.classId ?? null, slotId: target.slotId ?? null, startTime: null, roomId: null, ok: false, reason: 'Aula não encontrada.' });
          continue;
        }
        const base = { classId: found.id, slotId: found.slotId, startTime: found.startTime, roomId: found.roomId };
        if (found.date !== date) { outcomes.push({ ...base, ok: false, reason: 'Aula de outra data.' }); continue; }
        const own = me !== null && found.coachId === me;
        if (!can(role(), 'class.edit_any') && !(own && can(role(), 'class.edit_own'))) { outcomes.push({ ...base, ok: false, reason: 'Sem permissão para esta aula.' }); continue; }
        if (found.status === 'live' || found.status === 'done') { outcomes.push({ ...base, ok: false, reason: found.status === 'live' ? 'Aula em andamento: não alterada.' : 'Aula já finalizada.' }); continue; }
        firstBefore ??= effective(found, false).content;
        const db = load();
        save({ ...db, classes: db.classes.map((c) => (c.id === found.id ? { ...c, override: parsed, hasOverride: true, overrideByName: actor().name, overrideAt: new Date().toISOString(), revision: c.revision + 1 } : c)) });
        changed.push(found.id);
        outcomes.push({ ...base, ok: true });
      }
      if (changed.length) {
        const ok = outcomes.filter((o) => o.ok);
        const rooms = [...new Set(ok.map((o) => o.roomId))];
        audit({ roomId: rooms.length === 1 ? rooms[0] : null, classDate: date, classIds: changed, action: 'class.steps', summary: `Etapas alteradas para ${ok.map((o) => o.startTime).join(', ')}: ${describeChange(firstBefore, parsed)}`, before: firstBefore ? { blocks: firstBefore.blocks.map((b) => ({ id: b.id, name: b.name, timer: b.timer, prepSec: b.prepSec })) } : null, after: { blocks: parsed.blocks.map((b) => ({ id: b.id, name: b.name, timer: b.timer, prepSec: b.prepSec })) } });
      }
      return delay(outcomes);
    },
    listClassNotes: async (classId) => {
      if (!can(role(), 'session.control') && !can(role(), 'class.edit_own')) fail(403, 'Sem permissão para observações de aula.', 'timer_forbidden');
      return delay((load().notes ?? []).filter((n) => n.classId === classId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    },
    setAttendance: async (classId, input) => {
      const db = load();
      const cls = db.classes.find((c) => c.id === classId) ?? fail(404, 'Aula não encontrada.', 'class_not_found');
      const own = cls.coachId !== null && cls.coachId === memberIdForRole[role()];
      if (!own && !can(role(), 'class.assign')) fail(403, 'Somente o coach da aula ou a gestão pode informar presentes.', 'timer_forbidden');
      if (cls.status === 'cancelled') fail(409, 'Aula cancelada não recebe presença.', 'class_cancelled');
      if (input.presentCount !== null && (!Number.isInteger(input.presentCount) || input.presentCount < 0 || input.presentCount > 5000)) fail(400, 'Presentes inválido.', 'invalid_value');
      const rev = cls.attendanceRev ?? 0;
      if (rev !== input.expectedRev) {
        throw new TimerApiError('Outra pessoa registrou a presença desta aula antes. Confira o valor atual antes de salvar.', 409, 'attendance_conflict', { current: { presentCount: cls.presentCount ?? null, presentByName: cls.presentByName ?? null, presentAt: cls.presentAt ?? null, attendanceRev: rev } });
      }
      const who = actor();
      const next: DemoClass = { ...cls, presentCount: input.presentCount, presentByName: who.name, presentAt: new Date().toISOString(), attendanceRev: rev + 1 };
      save({ ...db, classes: db.classes.map((c) => (c.id === classId ? next : c)) });
      audit({ roomId: cls.roomId, classDate: cls.date, classIds: [cls.id], action: 'class.attendance', summary: `${cls.startTime}: presentes ${cls.presentCount ?? 'não informado'} → ${input.presentCount ?? 'não informado'}`, before: { presentCount: cls.presentCount ?? null }, after: { presentCount: input.presentCount } });
      return delay(next);
    },
    downloadBriefing: async (date) => {
      require('briefing.download');
      const db = load();
      const { buildBriefingData, renderBriefingPdf } = await import('@workspace/timer-engine/briefing');
      // Mesmo cálculo da visão geral (nomes de coach/sala e presença por ocorrência).
      const ovClasses = listClasses(date, date).map((c) => ({ ...c, coachName: db.members.find((m) => m.id === c.coachId)?.displayName ?? null, roomName: DEMO_ROOMS.find((r) => r.id === c.roomId)?.name ?? null, checkinCount: null }));
      const classes = ovClasses.map((c) => {
        const stored = c.id ? db.classes.find((x) => x.id === c.id) : null;
        const eff = effective(stored ?? ({ ...c, id: c.id ?? 'virtual', override: null } as DemoClass), false);
        return {
          ...c, id: c.id ?? null, capacity: c.capacity ?? null, enrolledCount: c.enrolledCount ?? null, presentCount: c.presentCount ?? null,
          programId: eff.program?.id ?? null, programTitle: eff.program?.title ?? null, programKind: eff.program?.kind ?? null, programStatus: eff.program?.status ?? null,
          explicitLink: !!c.programId, override: eff.source === 'override' ? eff.content : null, content: eff.content,
          notes: (db.notes ?? []).filter((n) => n.classId === c.id).map((n) => ({ kind: n.kind ?? 'operacional', authorName: n.authorName, createdAt: n.createdAt, text: n.text })),
        };
      });
      const data = buildBriefingData({ date, generatedAtMs: Date.now(), generatedBy: actor().name ?? "Gestor", alternatives: db.programs.filter((p) => p.date === date && p.kind === 'alternative' && p.status !== 'archived').length, classes });
      const bytes = renderBriefingPdf(data);
      return delay(new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' }));
    },
    addClassNote: async (classId, text, kind) => {
      if (!can(role(), 'session.control') && !can(role(), 'class.edit_own')) fail(403, 'Sem permissão para observações de aula.', 'timer_forbidden');
      const clean = text.trim();
      if (!clean || clean.length > 2000) fail(400, 'Escreva a observação (até 2000 caracteres).', 'invalid_value');
      const db = load();
      if (!db.classes.some((c) => c.id === classId)) fail(404, 'Aula não encontrada.', 'class_not_found');
      const who = actor();
      const note: ClassNote = { id: uid('note'), classId, authorId: who.userId, authorName: who.name, text: clean, createdAt: new Date().toISOString(), kind: kind ?? 'operacional' };
      save({ ...db, notes: [...(db.notes ?? []), note] });
      return delay(note);
    },
    listAudit: async ({ date, classId }) => {
      const all = load().audit ?? [];
      if (classId) {
        if (!can(role(), 'session.control') && !can(role(), 'class.assign')) fail(403, 'Sem permissão.', 'timer_forbidden');
        return delay(all.filter((e) => e.classIds.includes(classId)));
      }
      require('class.assign');
      const day = date ?? zonedParts(Date.now()).date;
      return delay(all.filter((e) => e.classDate === day));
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
        return { ...c, coachName: db.members.find((m) => m.id === c.coachId)?.displayName ?? null, roomName: DEMO_ROOMS.find((r) => r.id === c.roomId)?.name ?? null, capacity, enrolledCount: c.enrolledCount ?? null, presentCount: c.presentCount ?? null, checkinCount: checkin?.presences ?? null, remaining: capacity !== null && (c.enrolledCount ?? c.presentCount) != null ? Math.max(0, capacity - (c.enrolledCount ?? c.presentCount!)) : null };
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
      // No horário recorrente o professor é defaultCoachId (na aula é coachId).
      const { coachId, ...restChange } = change;
      const slotChange: Partial<Slot> = { ...restChange, ...(coachId !== undefined ? { defaultCoachId: coachId } : {}) };
      if (!slot.startDate || slot.startDate < from) {
        const next: Slot = { ...slot, ...slotChange, id: uid('slot'), startDate: from, seriesId: slot.seriesId ?? slot.id };
        save({ ...db, slots: [...db.slots.map((s) => (s.id === slotId ? { ...s, endDate: addDays(from, -1) } : s)), next] });
      } else {
        save({ ...db, slots: db.slots.map((s) => (s.id === slotId ? { ...s, ...slotChange } : s)) });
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
    updateSeries: async (seriesKey, input) => {
      require('class.assign');
      const db = load();
      const plan = planSeriesUpdate(db.slots, seriesKey, input, zonedParts(Date.now()).date, () => uid('slot'));
      if (plan.errors.length) fail(400, plan.errors.join(' '), 'invalid_series');
      const byId = new Map(plan.updates.map((u) => [u.id, u]));
      save({ ...db, slots: [...db.slots.map((s) => (byId.has(s.id) ? ({ ...s, ...byId.get(s.id)! } as Slot) : s)), ...(plan.inserts as Slot[])] });
      return delay({ summary: plan.summary });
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
      require(key === 'categories' ? 'program.edit' : key === 'workout_link' ? 'class.assign' : 'settings.manage');
      const db = load();
      save({ ...db, settings: { ...db.settings, [key]: value } });
    },
    displayCampaigns: async (roomId) => {
      const db = load();
      const room = (DEMO_ROOMS.find((r) => r.id === roomId) ?? DEMO_ROOM).id;
      const today = zonedParts(Date.now()).date;
      const campaigns = (db.campaigns ?? []).filter((c) => c.date === today && !c.cancelledAt && (!c.rooms.length || c.rooms.includes(room)));
      const played = [...new Set((db.campaignLog ?? []).filter((l) => l.roomId === room && l.event === 'start').map((l) => l.playKey))];
      return delay({ serverNow: Date.now(), roomId: room, campaigns, played });
    },
    logCampaign: async (roomId, entry) => {
      const db = load();
      const room = (DEMO_ROOMS.find((r) => r.id === roomId) ?? DEMO_ROOM).id;
      save({ ...db, campaignLog: [...(db.campaignLog ?? []), { campaignId: entry.campaignId, roomId: room, deviceId: 'demo-tv', event: entry.event, detail: entry.detail ?? null, createdAt: new Date().toISOString(), playKey: playKey(entry.campaignId, room) }].slice(-500) });
    },
    resolveVideoLink: async (link) => {
      const found = detectVideoLink(link);
      if (!found) return fail(400, 'Link não reconhecido. Use um link de vídeo do YouTube, do TikTok ou do Instagram.', 'unsupported_link');
      if (found.short) return fail(422, 'Na demonstração o link curto do TikTok não é aberto. Abra o vídeo no TikTok e copie o link completo.', 'tiktok_short_unresolved');
      return delay({ kind: found.kind, id: found.id });
    },
    listCampaigns: async () => {
      require('settings.manage');
      return delay((load().campaigns ?? []).map((c) => ({ ...c, imageDataUrl: null })).sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`)));
    },
    getCampaign: async (id) => {
      require('settings.manage');
      return delay((load().campaigns ?? []).find((c) => c.id === id) ?? fail(404, 'Campanha não encontrada.', 'campaign_not_found'));
    },
    createCampaign: async (input) => {
      require('settings.manage');
      const parsed = campaignInputSchema.safeParse(input);
      if (!parsed.success) fail(400, parsed.error.issues[0]?.message ?? 'Dados inválidos.', 'invalid_body');
      const ts = new Date().toISOString();
      const c: Campaign = { ...parsed.data!, id: uid('cmp'), cancelledAt: null, createdByName: actor().name, createdAt: ts, updatedAt: ts, revision: 1 };
      const db = load();
      save({ ...db, campaigns: [...(db.campaigns ?? []), c] });
      return delay(c);
    },
    updateCampaign: async (id, expectedRevision, input) => {
      require('settings.manage');
      const parsed = campaignInputSchema.safeParse(input);
      if (!parsed.success) fail(400, parsed.error.issues[0]?.message ?? 'Dados inválidos.', 'invalid_body');
      const db = load();
      const cur = (db.campaigns ?? []).find((c) => c.id === id) ?? fail(404, 'Campanha não encontrada.', 'campaign_not_found');
      if (cur.cancelledAt) fail(409, 'Campanha cancelada não pode ser editada.', 'campaign_cancelled');
      if (cur.revision !== expectedRevision) fail(409, 'A campanha foi alterada por outra pessoa. Recarregue antes de salvar.', 'campaign_revision_conflict');
      const next: Campaign = { ...cur, ...parsed.data!, updatedAt: new Date().toISOString(), revision: cur.revision + 1 };
      save({ ...db, campaigns: (db.campaigns ?? []).map((c) => (c.id === id ? next : c)) });
      return delay(next);
    },
    cancelCampaign: async (id) => {
      require('settings.manage');
      const db = load();
      const cur = (db.campaigns ?? []).find((c) => c.id === id) ?? fail(404, 'Campanha não encontrada.', 'campaign_not_found');
      const next: Campaign = { ...cur, cancelledAt: cur.cancelledAt ?? new Date().toISOString(), revision: cur.revision + 1 };
      save({ ...db, campaigns: (db.campaigns ?? []).map((c) => (c.id === id ? next : c)) });
      return delay(next);
    },
    campaignLog: async (id) => {
      require('settings.manage');
      return delay((load().campaignLog ?? []).filter((l) => l.campaignId === id).reverse().map(({ roomId, deviceId, event, detail, createdAt }) => ({ roomId, deviceId, event, detail, createdAt })));
    },
    // ---- Tela da TV por link (demonstração: token fictício local, sem segredo real)
    exchangeDisplayLink: async (roomId, token) => {
      const room = DEMO_ROOMS.find((r) => r.id === roomId) ?? fail(403, 'Link inválido ou substituído. Peça o link atual da sala.', 'display_link_invalid');
      const st = load().displayLinks?.[room.id] ?? { version: 1, active: true, updatedAt: '' };
      if (token !== demoLinkToken(room.id, st.version)) fail(403, 'Link inválido ou substituído. Peça o link atual da sala.', 'display_link_invalid');
      if (!st.active) fail(403, 'Tela desativada pela administração.', 'display_link_disabled');
      return delay({ ok: true as const, roomId: room.id, roomName: room.name });
    },
    getDisplayLink: async (roomId) => {
      require('rooms.manage');
      return delay(demoLinkView(load(), roomId));
    },
    setDisplayLinkActive: async (roomId, active) => {
      require('rooms.manage');
      const db = load();
      const cur = db.displayLinks?.[roomId] ?? { version: 1, active: true, updatedAt: '' };
      const next = { ...db, displayLinks: { ...(db.displayLinks ?? {}), [roomId]: { ...cur, active, updatedAt: new Date().toISOString() } } };
      save(next);
      return delay(demoLinkView(next, roomId));
    },
    rotateDisplayLink: async (roomId) => {
      require('rooms.manage');
      const db = load();
      const cur = db.displayLinks?.[roomId] ?? { version: 1, active: true, updatedAt: '' };
      const next = { ...db, displayLinks: { ...(db.displayLinks ?? {}), [roomId]: { ...cur, version: cur.version + 1, updatedAt: new Date().toISOString() } } };
      save(next);
      return delay(demoLinkView(next, roomId));
    },
    // ---- Avisos da TV com avatares (prévia local; mesmas regras do Worker)
    displayAvatarNotices: async (roomId) => {
      const db = load();
      if (!db.avatarEnabled) return delay({ enabled: false as const });
      const room = (DEMO_ROOMS.find((r) => r.id === roomId) ?? DEMO_ROOM).id;
      const device = `dev-demo-tv-${DEMO_ROOMS.findIndex((r) => r.id === room) + 1}`;
      const now = Date.now();
      const sends = (db.avatarSends ?? []).filter((o) => o.expiresMs > now && o.startMs <= now && targetsDevice(o.target!, room, device));
      const notices = (db.avatarNotices ?? []).filter((n) => (n.status === 'scheduled' && targetsDevice(n, room, device)) || (n.status !== 'ended' && sends.some((o) => o.noticeId === n.id))).map((n) => ({ ...n, text: sanitizeNoticeText(n.text), createdByName: null }));
      const displayed = (db.avatarLog ?? []).filter((l) => l.event === 'displayed' && l.deviceId === device).map((l) => deliveryKey(l.noticeId, l.occurrenceKey ?? '', device));
      return delay({ enabled: true as const, serverNow: now, roomId: room, target: device, notices, sends, displayed });
    },
    logAvatarNotice: async (roomId, entry) => {
      const db = load();
      const room = (DEMO_ROOMS.find((r) => r.id === roomId) ?? DEMO_ROOM).id;
      const device = `dev-demo-tv-${DEMO_ROOMS.findIndex((r) => r.id === room) + 1}`;
      if (entry.event === 'displayed' && (db.avatarLog ?? []).some((l) => l.event === 'displayed' && l.noticeId === entry.noticeId && l.occurrenceKey === entry.occurrenceKey && l.deviceId === device)) return;
      const row: AvatarLogRow = { id: uid('alog'), noticeId: entry.noticeId, occurrenceKey: entry.occurrenceKey, roomId: room, deviceId: device, event: entry.event, actorKind: 'device', actorName: null, detail: entry.detail ?? null, createdAt: new Date().toISOString() };
      save({ ...db, avatarLog: [...(db.avatarLog ?? []), row].slice(-500) });
    },
    listAvatarNotices: async () => {
      require('settings.manage');
      const db = load();
      const now = Date.now();
      return delay({ enabled: !!db.avatarEnabled, serverNow: now, notices: (db.avatarNotices ?? []).map((n) => ({ ...n, displayStatus: avatarDisplayStatus(n, now) })).sort((a, b) => Number(a.status === 'ended') - Number(b.status === 'ended') || b.createdAt.localeCompare(a.createdAt)) });
    },
    setAvatarNoticesEnabled: async (enabled) => {
      require('settings.manage');
      save({ ...load(), avatarEnabled: enabled });
      return delay({ enabled });
    },
    createAvatarNotice: async (input) => {
      require('settings.manage');
      const parsed = avatarNoticeInputSchema.safeParse(input);
      if (!parsed.success) fail(400, parsed.error!.issues[0]?.message ?? 'Dados inválidos.', 'invalid_body');
      const db = load();
      const ts = new Date().toISOString();
      const n: AvatarNotice = { ...parsed.data!, text: sanitizeNoticeText(parsed.data!.text), id: uid('av'), status: input.status, revision: 1, createdByName: actor().name, createdAt: ts, updatedAt: ts };
      avatarLogUser(db, n.id, 'created');
      if (input.status === 'scheduled') avatarLogUser(db, n.id, 'scheduled');
      save({ ...db, avatarNotices: [...(db.avatarNotices ?? []), n] });
      return delay(n);
    },
    updateAvatarNotice: async (id, expectedRevision, input) => {
      require('settings.manage');
      const parsed = avatarNoticeInputSchema.safeParse(input);
      if (!parsed.success) fail(400, parsed.error!.issues[0]?.message ?? 'Dados inválidos.', 'invalid_body');
      const db = load();
      const cur = (db.avatarNotices ?? []).find((n) => n.id === id) ?? fail(404, 'Aviso não encontrado.', 'avatar_notice_not_found');
      if (cur.status === 'ended') fail(409, 'Aviso encerrado não pode ser editado. Duplique para reutilizar.', 'avatar_notice_ended');
      if (cur.revision !== expectedRevision) fail(409, 'O aviso foi alterado por outra pessoa. Recarregue antes de salvar.', 'avatar_notice_revision_conflict');
      const next: AvatarNotice = { ...cur, ...parsed.data!, text: sanitizeNoticeText(parsed.data!.text), revision: cur.revision + 1, updatedAt: new Date().toISOString() };
      avatarLogUser(db, id, 'edited');
      save({ ...db, avatarNotices: (db.avatarNotices ?? []).map((n) => (n.id === id ? next : n)) });
      return delay(next);
    },
    setAvatarNoticeStatus: async (id, status) => {
      require('settings.manage');
      const db = load();
      const cur = (db.avatarNotices ?? []).find((n) => n.id === id) ?? fail(404, 'Aviso não encontrado.', 'avatar_notice_not_found');
      if (cur.status === 'ended') fail(409, 'Aviso já encerrado.', 'avatar_notice_ended');
      const next: AvatarNotice = { ...cur, status, revision: cur.revision + 1, updatedAt: new Date().toISOString() };
      avatarLogUser(db, id, status);
      save({ ...db, avatarNotices: (db.avatarNotices ?? []).map((n) => (n.id === id ? next : n)) });
      return delay(next);
    },
    duplicateAvatarNotice: async (id) => {
      require('settings.manage');
      const db = load();
      const cur = (db.avatarNotices ?? []).find((n) => n.id === id) ?? fail(404, 'Aviso não encontrado.', 'avatar_notice_not_found');
      const ts = new Date().toISOString();
      const copy: AvatarNotice = { ...cur, id: uid('av'), title: `${cur.title.slice(0, 52)} (cópia)`, status: 'draft', revision: 1, createdByName: actor().name, createdAt: ts, updatedAt: ts };
      avatarLogUser(db, copy.id, 'created', `Cópia de ${cur.id}`);
      save({ ...db, avatarNotices: [...(db.avatarNotices ?? []), copy] });
      return delay(copy);
    },
    sendAvatarNotice: async (id, target) => {
      require('settings.manage');
      const db = load();
      if (!db.avatarEnabled) fail(409, 'Ligue os avisos com avatares antes de enviar para a TV.', 'avatar_notices_disabled');
      const cur = (db.avatarNotices ?? []).find((n) => n.id === id) ?? fail(404, 'Aviso não encontrado.', 'avatar_notice_not_found');
      if (cur.status === 'ended') fail(409, 'Aviso encerrado. Duplique para enviar de novo.', 'avatar_notice_ended');
      if (!target.rooms.length) fail(400, 'Escolha a sala.', 'invalid_body');
      const now = Date.now();
      const occ: Occurrence = { noticeId: id, occurrenceKey: `now-${crypto.randomUUID()}`, startMs: now, expiresMs: now + Math.min(OCCURRENCE_VALIDITY_MS, 5 * 60_000), priority: 3, target };
      avatarLogUser(db, id, 'sent', `Salas: ${target.rooms.join(', ')}`, occ.occurrenceKey);
      save({ ...db, avatarSends: [...(db.avatarSends ?? []).filter((o) => o.expiresMs > now), occ] });
      return delay(occ);
    },
    avatarNoticeLog: async (id) => {
      require('settings.manage');
      return delay((load().avatarLog ?? []).filter((l) => l.noticeId === id).reverse());
    },
    displayToday: async (roomId) => {
      const now = Date.now();
      const today = zonedParts(now).date;
      const db = load();
      const room = DEMO_ROOMS.find((r) => r.id === roomId) ?? DEMO_ROOM;
      const classes = listClasses(today, addDays(today, 1)).filter((c) => c.roomId === room.id).map((cls) => {
        let content: ProgramContent | null = null;
        const stored = cls.id ? db.classes.find((c) => c.id === cls.id) : null;
        if (stored) content = effective(stored, true).content;
        else {
          // Aula ainda não materializada: treino PRINCIPAL publicado da data (versão pública), como o servidor.
          const main = db.settings.workout_link === 'manual' ? null : db.programs.find((p) => p.date === cls.date && p.kind === 'main' && p.status !== 'archived' && isProgramVisible(p, now));
          if (main) content = publicProgramContent(main.content);
        }
        return { ...cls, content, coachName: db.members.find((m) => m.id === cls.coachId)?.displayName ?? null };
      });
      const relevant = pickRelevantClass(classes.map((c) => ({ ...c, id: c.id ?? `${c.slotId}:${c.date}` })), now);
      return delay({ room, serverNow: now, today, classes, currentKey: relevant.current?.id ?? null, nextKey: relevant.next?.id ?? null, announcements: db.settings.announcements ?? null, institutional: db.settings.institutional ?? null });
    },
    connectRoom: ({ roomId, asDisplay }, listener): RoomConnection => {
      roomById(roomId);
      const entry = { listener, asDisplay, roomId };
      listeners.add(entry);
      listener.onStatus('online');
      const room = settleRoom(loadRoom(roomId), Date.now());
      queueMicrotask(() => {
        listener.onMessage({ type: 'state', room: asDisplay ? publicRoomView(room) : room, serverNow: Date.now() });
        presence(roomId);
      });
      return {
        send: (envelope) => {
          const { room: next, result } = execute(roomId, envelope);
          const ack: ServerMessage = { type: 'ack', commandId: envelope.commandId, result, version: next.version };
          queueMicrotask(() => listener.onMessage(ack));
        },
        ping: () => queueMicrotask(() => listener.onMessage({ type: 'pong', t0: Date.now(), serverNow: Date.now() })),
        close: () => {
          listeners.delete(entry);
          presence(roomId);
        },
      };
    },
    sendCommand: async (roomId, envelope) => {
      const { room, result } = execute(roomId, envelope);
      return delay({ result, version: room.version, room, serverNow: Date.now() });
    },
  };
}

/** Resumo legível da mudança de etapas (mesmo critério do servidor: describeContentChange). */
function describeChange(before: ProgramContent | null, after: ProgramContent): string {
  if (!before) return `${after.blocks.length} etapa(s) definidas para a aula`;
  const changes: string[] = [];
  const name = (b: ProgramContent['blocks'][number]) => b.name || b.category;
  after.blocks.forEach((b, i) => {
    const prev = before.blocks.find((x) => x.id === b.id) ?? before.blocks[i];
    if (!prev) return void changes.push(`+ ${name(b)}`);
    const diff: string[] = [];
    if (prev.name !== b.name) diff.push('nome');
    if (JSON.stringify(prev.timer) !== JSON.stringify(b.timer)) diff.push('tempo');
    if (prev.prepSec !== b.prepSec) diff.push('largada');
    if (prev.description !== b.description || prev.descriptionMode !== b.descriptionMode) diff.push('descrição');
    if (JSON.stringify(prev.staffInfo) !== JSON.stringify(b.staffInfo) || prev.coachNotes !== b.coachNotes) diff.push('instruções');
    if (diff.length) changes.push(`${name(b)}: ${diff.join(', ')}`);
  });
  before.blocks.forEach((b) => {
    if (!after.blocks.some((x) => x.id === b.id)) changes.push(`− ${name(b)}`);
  });
  return changes.length ? changes.join('; ').slice(0, 380) : 'sem diferenças de etapa';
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
