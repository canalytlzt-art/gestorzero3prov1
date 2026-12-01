import type {
  CommandEnvelope,
  CommandResult,
  ProgramContent,
  RoomState,
  ServerMessage,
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
}

export interface Program {
  id: string;
  date: string;
  title: string;
  status: 'draft' | 'published' | 'archived';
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

export interface Device {
  id: string;
  roomId: string;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export interface Announcement {
  id: string;
  text: string;
  active: boolean;
}

export interface TimerSettings {
  announcements?: Announcement[] | null;
  institutional?: { message: string } | null;
  audio_defaults?: Partial<RoomState['audio']> | null;
  display_defaults?: Partial<RoomState['display']> | null;
  /** Categorias personalizadas reutilizáveis no planejamento. */
  categories?: string[] | null;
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
export interface TimerBackend {
  readonly kind: 'http' | 'demo';
  me(): Promise<TimerMe>;
  listMembers(): Promise<Member[]>;
  saveMember(input: Omit<Member, 'id'> & { id?: string }): Promise<Member>;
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
  updateClass(id: string, input: { expectedRevision: number; title?: string; startTime?: string; durationMin?: number; coachId?: string | null; programId?: string | null; override?: ProgramContent | null; status?: 'scheduled' | 'cancelled' }): Promise<ClassItem>;
  listTemplates(): Promise<Template[]>;
  saveTemplate(input: { id?: string; name: string; category: string; description: string; content: ProgramContent; favorite: boolean; kind: Template['kind'] }): Promise<Template>;
  deleteTemplate(id: string): Promise<void>;
  getSettings(): Promise<TimerSettings>;
  putSetting(key: keyof TimerSettings, value: unknown): Promise<void>;
  listDevices(): Promise<Device[]>;
  revokeDevice(id: string): Promise<void>;
  claimPairing(code: string, roomId: string, name: string): Promise<{ deviceId: string }>;
  startPairing(): Promise<{ code: string; expiresAt: string }>;
  pairingStatus(): Promise<{ paired: boolean; roomId?: string | null; code?: string; expiresAt?: string }>;
  displayToday(roomId?: string): Promise<DisplayToday>;
  connectRoom(target: { roomId: string; asDisplay: boolean }, listener: RoomListener): RoomConnection;
  sendCommand(roomId: string, envelope: CommandEnvelope): Promise<CommandResponse>;
}

export class TimerApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'TimerApiError';
  }
}
