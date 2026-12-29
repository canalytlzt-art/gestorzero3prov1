import type {
  CommandEnvelope,
  CommandResult,
  ProgramContent,
  PrRecord,
  RoomState,
  ServerMessage,
  StudentScreen,
  TimerPermission,
  TimerRole,
} from '@workspace/timer-engine';

/** Formatos espelhados das respostas do Worker (src/worker/timer/store.ts). */
export interface TimerMe {
  role: TimerRole;
  name: string | null;
  memberId: string | null;
  email: string | null;
  permissions: TimerPermission[];
  rooms: Room[];
  /** Salas cuja TV o perfil pode controlar (coach: só a da aula dele hoje). */
  controlRooms?: Room[];
}

export interface Room {
  id: string;
  name: string;
  active: boolean;
}

export interface Member {
  id: string;
  email: string;
  displayName: string;
  role: 'head_coach' | 'coach';
  active: boolean;
  modality?: string | null;
  notes?: string | null;
  /** active | blocked | deleted (V1.5). */
  accessStatus?: 'active' | 'blocked' | 'deleted';
  clerkUserId?: string | null;
}

/** Cadastro recebido do Clerk aguardando o administrador (V1.5). */
export interface AccessRequest {
  clerkUserId: string;
  email: string | null;
  username: string | null;
  fullName: string | null;
  signedUpAt: string | null;
  status: 'pending' | 'approved' | 'dismissed';
  memberId: string | null;
  source: 'webhook' | 'session';
  clerkDeleted: boolean;
  createdAt: string;
}

export interface FutureClasses {
  instances: Array<{ id: string; date: string; startTime: string; title: string }>;
  slots: Array<{ id: string; weekday: number; startTime: string; title: string }>;
}


export interface Slot {
  id: string;
  roomId: string;
  weekday: number;
  startTime: string;
  durationMin: number;
  title: string;
  defaultCoachId: string | null;
  active: boolean;
  startDate?: string | null;
  endDate?: string | null;
  capacity?: number | null;
  seriesId?: string | null;
}

export interface Program {
  id: string;
  date: string;
  title: string;
  status: 'draft' | 'published' | 'archived';
  kind: 'main' | 'alternative';
  publishAt: string | null;
  content: ProgramContent;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

export interface ClassItem {
  id: string | null;
  date: string;
  slotId: string | null;
  roomId: string;
  startTime: string;
  durationMin: number;
  title: string;
  coachId: string | null;
  programId: string | null;
  hasOverride: boolean;
  status: 'scheduled' | 'live' | 'done' | 'cancelled';
  revision: number;
  capacity?: number | null;
  enrolledCount?: number | null;
  substituted?: boolean;
  suspended?: boolean;
  /** Última adaptação de etapas: profissional autenticado e quando. */
  overrideByName?: string | null;
  overrideAt?: string | null;
  /** Professor bloqueado/excluído: precisa de substituto. */
  needsSubstitute?: boolean;
  /** Remarcada a partir desta ocorrência (a original não conta mais). */
  movedFromId?: string | null;
  /** V1.6: presentes confirmados (null = não informado; 0 = zero presentes). */
  presentCount?: number | null;
  presentByName?: string | null;
  presentAt?: string | null;
  attendanceRev?: number;
  /** Descrição editável do horário (ex.: "Turma das 7h"); null = padrão. */
  label?: string | null;
}

/** "Salvar para quais horários?": alvo e resultado por aula. */
export interface OverrideTarget { classId?: string | null; slotId?: string | null }
export interface OverrideOutcome { classId: string | null; slotId: string | null; startTime: string | null; roomId: string | null; ok: boolean; reason?: string }

/** Observação de aula (privada da equipe; nunca vai para a TV). */
export interface DisplayCampaigns { serverNow: number; roomId: string; campaigns: import('@workspace/timer-engine').Campaign[]; played: string[] }
export type AvatarNoticeView = import('@workspace/timer-engine').AvatarNotice & { displayStatus: import('@workspace/timer-engine').AvatarNoticeStatus | 'active' };
export interface AvatarNoticesAdmin { enabled: boolean; serverNow: number; notices: AvatarNoticeView[] }
export type DisplayAvatarNotices =
  | { enabled: false }
  | { enabled: true; serverNow: number; roomId: string; target: string; notices: import('@workspace/timer-engine').AvatarNotice[]; sends: import('@workspace/timer-engine').Occurrence[]; displayed: string[] };
export interface AvatarLogRow { id: string; noticeId: string; occurrenceKey: string | null; roomId: string | null; deviceId: string | null; event: import('@workspace/timer-engine').AvatarLogEvent; actorKind: 'user' | 'device' | 'system'; actorName: string | null; detail: string | null; createdAt: string }
export type AvatarNoticeSave = import('@workspace/timer-engine').AvatarNoticeInput;
export interface DisplayLinkView { roomId: string; roomName: string; active: boolean; version: number; updatedAt: string; path: string | null }
export interface CampaignLogEntry { roomId: string; deviceId: string | null; event: string; detail: string | null; createdAt: string }
export type NoteKind = 'tecnica' | 'operacional';
export interface ClassNote { id: string; classId: string; authorId: string; authorName: string | null; text: string; createdAt: string; kind?: NoteKind }
export interface AttendanceCurrent { presentCount: number | null; presentByName: string | null; presentAt: string | null; attendanceRev: number }

/** Registro de auditoria gravado pelo sistema. */
export interface AuditEntry {
  id: string;
  createdAt: string;
  actorId: string;
  actorName: string | null;
  roomId: string | null;
  classDate: string | null;
  classIds: string[];
  action: string;
  summary: string;
  before: unknown;
  after: unknown;
}

export interface Absence {
  id: string;
  memberId: string;
  startDate: string;
  endDate: string;
  reason: 'ferias' | 'afastamento' | 'outro';
  substituteMemberId: string | null;
  notes: string | null;
}

export interface GradeConfig {
  memberId: string | null;
  title: string;
  roomId: string;
  startDate: string;
  /** null = repete sem data final. */
  endDate: string | null;
  weekdays: number[];
  times: string[];
  durationMin: number;
  capacity?: number | null;
}

export type RecurrenceScope = 'this' | 'following' | 'all';
export interface ClassChange { startTime?: string; durationMin?: number; coachId?: string | null; title?: string; capacity?: number | null }

export interface DayOverview {
  date: string;
  serverNow: number;
  mainProgram: { id: string; title: string; status: Program['status']; published: boolean; blocks: number } | null;
  programs: Array<{ id: string; title: string; status: Program['status']; kind: Program['kind'] }>;
  totals: { scheduled: number; live: number; done: number; cancelled: number };
  classes: Array<ClassItem & { coachName: string | null; roomName: string | null; presentCount: number | null; checkinCount?: number | null; remaining: number | null }>;
}

export interface ClassDetail {
  class: ClassItem & { override: ProgramContent | null };
  content: ProgramContent | null;
  source: 'override' | 'program' | 'none';
  program: { id: string; title: string; status: Program['status']; revision: number } | null;
}

export interface Template {
  id: string;
  name: string;
  category: string;
  description: string;
  content: ProgramContent;
  favorite: boolean;
  kind: 'workout' | 'quick_timer';
  ownerId: string;
  updatedAt: string;
}

/** Aviso institucional (formato V1.4; avisos antigos são normalizados por normalizeNotice). */
export type Announcement = import('@workspace/timer-engine').Notice;

export interface TimerSettings {
  announcements?: Announcement[] | null;
  institutional?: { message: string } | null;
  audio_defaults?: Partial<RoomState['audio']> | null;
  display_defaults?: Partial<RoomState['display']> | null;
  /** Categorias personalizadas reutilizáveis no planejamento. */
  categories?: string[] | null;
  holidays?: string[] | null;
  grade_presets?: Array<{ id: string; name: string; config: Omit<GradeConfig, 'startDate' | 'endDate'> }> | null;
  /** Vínculo do treino nas aulas: auto = treino principal do dia; manual = só o que o coach vincular. */
  workout_link?: 'auto' | 'manual' | null;
}

export interface DisplayToday {
  room: Room | null;
  serverNow: number;
  today: string;
  classes: Array<ClassItem & { content: ProgramContent | null; coachName: string | null }>;
  currentKey: string | null;
  nextKey: string | null;
  announcements: Announcement[] | null;
  institutional: { message: string } | null;
}

export type ConnectionStatus = 'connecting' | 'online' | 'reconnecting' | 'offline';

export interface RoomConnection {
  send(envelope: CommandEnvelope): void;
  ping(): void;
  close(): void;
}

export interface RoomListener {
  onMessage(message: ServerMessage): void;
  onStatus(status: ConnectionStatus): void;
  /** Servidor encerrou a TV por link (tela desativada ou novo link): não reconectar. */
  onRevoked?(): void;
}

export interface CommandResponse {
  result: CommandResult;
  version: number;
  room: RoomState;
  serverNow: number;
}

/**
 * Contrato único usado pelas telas. Implementações:
 *  - HttpTimerBackend: Worker + Durable Object (produção/teste);
 *  - DemoTimerBackend: prévia local com dados fictícios (somente com VITE_ZERO3_DEMO=1).
 */
/** Alunos e treinos enviados pelos professores (app do aluno). */
export type WorkoutStatus = 'pending' | 'done' | 'missed';
export interface Student { id: string; displayName: string; email: string; active: boolean; linked: boolean; groupIds: string[]; createdAt: string }
export interface StudentGroup { id: string; name: string; active: boolean; studentIds: string[] }
/** Vídeo anexado ao treino (geral quando blockId é null). */
export interface WorkoutVideo { title: string; url: string; blockId: string | null; blockLabel: string | null }
/** Vídeo da biblioteca reutilizável ("SNATCH" → link). */
export interface LibraryVideo { id: string; title: string; url: string; active: boolean; createdAt: string }
/** Comentário geral (blockId null) ou de uma etapa; visível a todos que receberam o treino. */
export interface WorkoutComment { id: string; authorKind: 'student' | 'staff'; authorName: string; mine: boolean; /** Regra do servidor: aluno só o próprio até 10 min; equipe qualquer um. */ canDelete: boolean; blockId: string | null; blockLabel: string | null; text: string; createdAt: string }
export interface WorkoutRecipient { studentId: string; name: string; status: WorkoutStatus; doneAt: string | null; comment: string | null }
export interface WorkoutAssignment {
  id: string; date: string; title: string; notes: string; content: ProgramContent | null;
  targetType: 'student' | 'group'; targetId: string; targetName: string; status: 'active' | 'cancelled';
  createdByName: string | null; createdAt: string; recipients: WorkoutRecipient[];
  videos: WorkoutVideo[]; commentCount: number;
}
export interface StudentMe { id: string; name: string; email: string; groups: string[]; today: string; /** Senha provisória da equipe: o app pede uma nova antes de seguir. */ mustChangePassword?: boolean }
export interface StudentWorkout {
  id: string; date: string; title: string; notes: string; content: ProgramContent | null; targetName: string;
  createdByName: string | null; status: WorkoutStatus; doneAt: string | null; comment: string | null; canMark: boolean;
  videos: WorkoutVideo[]; commentCount: number;
}
/** Registro de PR enviado pelo aluno (carga em kg; null = PR de repetições). */
export interface PrInputData { movementId: string; loadKg: number | null; reps: number; date: string; note: string }
/** Tela temporária da TV do aluno (3 h). path inclui a assinatura no fragmento (#t=…). */
export interface StudentScreenView { id: string; version: number; expiresAt: string; path: string | null }
export interface StudentScreenRead { version: number; serverNow: number; expiresAt: string; clientOffsetMs: number; unchanged: boolean; ownerName?: string; state?: unknown }
export type WorkoutInput = { date: string; title: string; notes: string; content: ProgramContent | null; targetType: 'student' | 'group'; targetId: string; videos: Array<{ title: string; url: string; blockId: string | null }> };

export interface TimerBackend {
  listStudents(): Promise<Student[]>;
  saveStudent(input: { id?: string; displayName: string; email: string; active: boolean; groupIds: string[] }): Promise<Student>;
  /** Cria (ou troca a senha do) login do aluno com e-mail + senha e já vincula ao cadastro (29/12/2026). */
  createStudentAccess(id: string, input: { password: string; username?: string | null }): Promise<{ created: boolean; login: string; username: string | null }>;
  listStudentGroups(): Promise<StudentGroup[]>;
  saveStudentGroup(input: { id?: string; name: string; active: boolean; studentIds: string[] }): Promise<StudentGroup>;
  listWorkouts(from: string, to: string): Promise<WorkoutAssignment[]>;
  createWorkout(input: WorkoutInput): Promise<WorkoutAssignment>;
  cancelWorkout(id: string): Promise<void>;
  studentMe(): Promise<StudentMe>;
  /** O aluno troca a própria senha provisória. */
  changeStudentPassword(password: string): Promise<{ changed: boolean }>;
  studentWorkouts(from: string, to: string): Promise<StudentWorkout[]>;
  markStudentWorkout(id: string, done: boolean, comment: string | null): Promise<StudentWorkout>;
  listVideos(): Promise<LibraryVideo[]>;
  saveVideo(input: { id?: string; title: string; url: string; active: boolean }): Promise<LibraryVideo>;
  /** Comentários do treino: `as` = 'staff' (Gestor) ou 'student' (app do aluno). */
  listWorkoutComments(id: string, as: 'staff' | 'student'): Promise<WorkoutComment[]>;
  addWorkoutComment(id: string, as: 'staff' | 'student', input: { text: string; blockId: string | null }): Promise<WorkoutComment[]>;
  /** Apaga um comentário (D9: aluno só o próprio até 10 min; equipe qualquer um). */
  deleteWorkoutComment(id: string, as: 'staff' | 'student', commentId: string): Promise<WorkoutComment[]>;
  /** PR do aluno logado. */
  studentPrs(): Promise<PrRecord[]>;
  addStudentPr(input: PrInputData): Promise<PrRecord[]>;
  deleteStudentPr(id: string): Promise<PrRecord[]>;
  /** Cronômetro do aluno na TV (link de 3 h). */
  studentScreen(): Promise<StudentScreenView | null>;
  openStudentScreen(state: StudentScreen, clientNow: number): Promise<StudentScreenView>;
  updateStudentScreen(state: StudentScreen, clientNow: number): Promise<StudentScreenView>;
  closeStudentScreen(): Promise<void>;
  /** Leitura pública da TV do aluno (sem login, com a assinatura do link). */
  viewStudentScreen(id: string, token: string, since?: number): Promise<StudentScreenRead>;
  readonly kind: 'http' | 'demo';
  me(): Promise<TimerMe>;
  listMembers(): Promise<Member[]>;
  saveMember(input: Omit<Member, 'id'> & { id?: string }): Promise<Member>;
  listAccessRequests(status?: 'pending' | 'all'): Promise<AccessRequest[]>;
  approveAccessRequest(clerkUserId: string, input: { role: Member['role'] | 'student'; displayName?: string | null }): Promise<{ memberId: string; displayName: string; role: Member['role'] | 'student' }>;
  dismissAccessRequest(clerkUserId: string): Promise<void>;
  setMemberAccess(memberId: string, status: 'active' | 'blocked' | 'deleted', confirm?: string): Promise<{ memberId: string; status: string; future: FutureClasses | null }>;
  moveClass(input: { classId?: string | null; slotId?: string | null; date: string; toDate: string; toStartTime?: string; toRoomId?: string; toDurationMin?: number }): Promise<{ from: ClassItem; to: ClassItem }>;
  listRooms(): Promise<Room[]>;
  saveRoom(input: { id?: string; name: string; active: boolean }): Promise<Room>;
  listSlots(): Promise<Slot[]>;
  saveSlot(input: Omit<Slot, 'id'> & { id?: string }): Promise<Slot>;
  listPrograms(from: string, to: string): Promise<Program[]>;
  getProgram(id: string): Promise<Program>;
  createProgram(input: { date: string; title: string; content: ProgramContent }): Promise<Program>;
  updateProgram(id: string, input: { expectedRevision: number; title?: string; date?: string; content?: ProgramContent }): Promise<Program>;
  publishProgram(id: string, expectedRevision: number, publishAt: string | null): Promise<Program>;
  unpublishProgram(id: string, expectedRevision: number): Promise<Program>;
  archiveProgram(id: string, expectedRevision: number): Promise<Program>;
  copyProgram(programId: string, toDate: string, blockIds?: string[]): Promise<Program>;
  copyWeek(fromWeekStart: string, toWeekStart: string): Promise<Program[]>;
  listClasses(from: string, to: string): Promise<ClassItem[]>;
  ensureClass(slotId: string, date: string): Promise<ClassItem>;
  createClass(input: { date: string; roomId: string; startTime: string; durationMin: number; title: string; coachId: string | null; programId: string | null }): Promise<ClassItem>;
  getClass(id: string): Promise<ClassDetail>;
  updateClass(id: string, input: { expectedRevision: number; title?: string; startTime?: string; durationMin?: number; coachId?: string | null; programId?: string | null; override?: ProgramContent | null; status?: 'scheduled' | 'cancelled'; capacity?: number | null; enrolledCount?: number | null; label?: string | null }): Promise<ClassItem>;
  makeMainProgram(id: string): Promise<Program>;
  activateProgram(classId: string, programId: string | null, scope: 'class' | 'room', force?: boolean): Promise<ClassItem[]>;
  cancelClass(classId: string, mode: 'cancel' | 'remove' | 'restore'): Promise<ClassItem>;
  applyClassOverride(input: { date: string; targets: OverrideTarget[]; content: ProgramContent }): Promise<OverrideOutcome[]>;
  listClassNotes(classId: string): Promise<ClassNote[]>;
  addClassNote(classId: string, text: string, kind?: NoteKind): Promise<ClassNote>;
  /** V1.6: presentes da ocorrência; 409 `attendance_conflict` traz `details.current`. */
  setAttendance(classId: string, input: { presentCount: number | null; expectedRev: number }): Promise<ClassItem>;
  /** V1.6: briefing diário em PDF (somente Gestor; validado no servidor). */
  downloadBriefing(date: string): Promise<Blob>;
  listAudit(filter: { date?: string; classId?: string }): Promise<AuditEntry[]>;
  overview(date: string): Promise<DayOverview>;
  listAbsences(): Promise<Absence[]>;
  createAbsence(input: Omit<Absence, 'id'>): Promise<Absence>;
  deleteAbsence(id: string): Promise<void>;
  previewGrade(config: GradeConfig): Promise<import('@workspace/timer-engine').GradePlan>;
  createGrade(config: GradeConfig): Promise<{ plan: import('@workspace/timer-engine').GradePlan; created: Slot[]; seriesId: string | null }>;
  changeRecurring(slotId: string, date: string, scope: RecurrenceScope, change: ClassChange): Promise<unknown>;
  endRecurring(slotId: string, date: string, scope: 'following' | 'all'): Promise<unknown>;
  /** Edita a recorrência inteira (mesmo seriesId) a partir de `from`; `slots` vazio encerra. */
  updateSeries(seriesKey: string, input: import('@workspace/timer-engine').SeriesUpdate): Promise<{ summary: { kept: number; changed: number; added: number; removed: number } }>;
  listTemplates(): Promise<Template[]>;
  saveTemplate(input: { id?: string; name: string; category: string; description: string; content: ProgramContent; favorite: boolean; kind: Template['kind'] }): Promise<Template>;
  deleteTemplate(id: string): Promise<void>;
  getSettings(): Promise<TimerSettings>;
  putSetting(key: keyof TimerSettings, value: unknown): Promise<void>;
  displayToday(roomId?: string): Promise<DisplayToday>;
  /** V1.6: campanhas de imagem/vídeo do dia para a sala + exibições já iniciadas. */
  displayCampaigns(roomId?: string): Promise<DisplayCampaigns>;
  logCampaign(roomId: string | undefined, entry: { campaignId: string; event: import('@workspace/timer-engine').CampaignLogEvent; detail?: string | null }): Promise<void>;
  listCampaigns(from?: string, to?: string): Promise<import('@workspace/timer-engine').Campaign[]>;
  getCampaign(id: string): Promise<import('@workspace/timer-engine').Campaign>;
  createCampaign(input: import('@workspace/timer-engine').CampaignInput): Promise<import('@workspace/timer-engine').Campaign>;
  updateCampaign(id: string, expectedRevision: number, input: import('@workspace/timer-engine').CampaignInput): Promise<import('@workspace/timer-engine').Campaign>;
  cancelCampaign(id: string): Promise<import('@workspace/timer-engine').Campaign>;
  campaignLog(id: string): Promise<CampaignLogEntry[]>;
  /** Reconhece o link de vídeo (YouTube, TikTok, Instagram); link curto do TikTok é resolvido no servidor. */
  resolveVideoLink(link: string): Promise<{ kind: 'youtube' | 'tiktok' | 'instagram'; id: string }>;
  // Tela da TV por link fixo (troca do token do fragmento e administração por sala)
  exchangeDisplayLink(roomId: string, token: string): Promise<{ ok: true; roomId: string; roomName: string }>;
  getDisplayLink(roomId: string): Promise<DisplayLinkView>;
  setDisplayLinkActive(roomId: string, active: boolean): Promise<DisplayLinkView>;
  rotateDisplayLink(roomId: string): Promise<DisplayLinkView>;
  // Avisos da TV com avatares (flag; só Gestor administra)
  displayAvatarNotices(roomId?: string): Promise<DisplayAvatarNotices>;
  logAvatarNotice(roomId: string | undefined, entry: { noticeId: string; occurrenceKey: string; event: 'displayed' | 'expired' | 'failed'; detail?: string | null }): Promise<void>;
  listAvatarNotices(): Promise<AvatarNoticesAdmin>;
  setAvatarNoticesEnabled(enabled: boolean): Promise<{ enabled: boolean }>;
  createAvatarNotice(input: AvatarNoticeSave & { status: 'draft' | 'scheduled' }): Promise<import('@workspace/timer-engine').AvatarNotice>;
  updateAvatarNotice(id: string, expectedRevision: number, input: AvatarNoticeSave): Promise<import('@workspace/timer-engine').AvatarNotice>;
  setAvatarNoticeStatus(id: string, status: 'scheduled' | 'paused' | 'ended'): Promise<import('@workspace/timer-engine').AvatarNotice>;
  duplicateAvatarNotice(id: string): Promise<import('@workspace/timer-engine').AvatarNotice>;
  sendAvatarNotice(id: string, target: { rooms: string[]; devices: string[] }): Promise<import('@workspace/timer-engine').Occurrence>;
  avatarNoticeLog(id: string): Promise<AvatarLogRow[]>;
  connectRoom(target: { roomId: string; asDisplay: boolean }, listener: RoomListener): RoomConnection;
  sendCommand(roomId: string, envelope: CommandEnvelope): Promise<CommandResponse>;
}

export class TimerApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'TimerApiError';
  }
}
