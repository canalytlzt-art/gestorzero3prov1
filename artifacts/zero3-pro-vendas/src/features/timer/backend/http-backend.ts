import { browserSocketDeps, connectRoomSocket } from '../live/room-socket';
import { TimerApiError, type TimerBackend } from './types';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

async function baseRequest<T>(method: string, path: string, body?: unknown, extra?: Record<string, string>): Promise<T> {
  const response = await fetch(`${basePath}/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extra },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string; code?: string };
    throw new TimerApiError(payload.error ?? `Falha na solicitação (${response.status}).`, response.status, payload.code, data);
  }
  return data as T;
}

const q = (params: Record<string, string | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
  const text = search.toString();
  return text ? `?${text}` : '';
};

/**
 * `previewStudentId`: "Visualizar como aluno" — as rotas do app do aluno vão com o cabeçalho de prévia
 * (somente leitura, conferido no servidor).
 */
export function createHttpTimerBackend(options: { previewStudentId?: string } = {}): TimerBackend {
  const preview = options.previewStudentId;
  const request = <T,>(method: string, path: string, body?: unknown) =>
    baseRequest<T>(method, path, body, preview && path.startsWith('/timer/student/') ? { 'x-zero3-student-preview': preview } : undefined);
  return {
    kind: 'http',
    me: () => request('GET', '/timer/me'),
    listMembers: () => request('GET', '/timer/members'),
    saveMember: ({ id, ...input }) => (id ? request('PATCH', `/timer/members/${id}`, input) : request('POST', '/timer/members', input)),
    listRooms: () => request('GET', '/timer/rooms'),
    saveRoom: ({ id, ...input }) => (id ? request('PATCH', `/timer/rooms/${id}`, input) : request('POST', '/timer/rooms', input)),
    listSlots: () => request('GET', '/timer/slots'),
    saveSlot: ({ id, ...input }) => (id ? request('PATCH', `/timer/slots/${id}`, input) : request('POST', '/timer/slots', input)),
    listPrograms: (from, to) => request('GET', `/timer/programs${q({ from, to })}`),
    getProgram: (id) => request('GET', `/timer/programs/${id}`),
    createProgram: (input) => request('POST', '/timer/programs', input),
    updateProgram: (id, input) => request('PATCH', `/timer/programs/${id}`, input),
    publishProgram: (id, expectedRevision, publishAt) => request('POST', `/timer/programs/${id}/publish`, { expectedRevision, publishAt }),
    unpublishProgram: (id, expectedRevision) => request('POST', `/timer/programs/${id}/unpublish`, { expectedRevision, publishAt: null }),
    archiveProgram: (id, expectedRevision) => request('POST', `/timer/programs/${id}/archive`, { expectedRevision }),
    copyProgram: (programId, toDate, blockIds) => request('POST', '/timer/programs/copy', { programId, toDate, ...(blockIds ? { blockIds } : {}) }),
    copyWeek: (fromWeekStart, toWeekStart) => request('POST', '/timer/programs/copy-week', { fromWeekStart, toWeekStart }),
    listClasses: (from, to) => request('GET', `/timer/classes${q({ from, to })}`),
    ensureClass: (slotId, date) => request('POST', '/timer/classes/ensure', { slotId, date }),
    createClass: (input) => request('POST', '/timer/classes', input),
    getClass: (id) => request('GET', `/timer/classes/${id}`),
    updateClass: (id, input) => request('PATCH', `/timer/classes/${id}`, input),
    makeMainProgram: (id) => request('POST', `/timer/programs/${id}/make-main`),
    activateProgram: (classId, programId, scope, force) => request('POST', `/timer/classes/${classId}/activate`, { programId, scope, force: !!force }),
    cancelClass: (classId, mode) => request('POST', `/timer/classes/${classId}/${mode}`),
    applyClassOverride: (input) => request('POST', '/timer/classes/apply-override', input),
    listClassNotes: (classId) => request('GET', `/timer/classes/${classId}/notes`),
    addClassNote: (classId, text, kind) => request('POST', `/timer/classes/${classId}/notes`, { text, kind: kind ?? 'operacional' }),
    setAttendance: (classId, input) => request('PUT', `/timer/classes/${classId}/attendance`, input),
    downloadBriefing: async (date) => {
      const response = await fetch(`${basePath}/api/timer/briefing.pdf?date=${encodeURIComponent(date)}`, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
        throw new TimerApiError(payload.error ?? `Falha ao gerar o briefing (${response.status}).`, response.status, payload.code);
      }
      return response.blob();
    },
    listAudit: ({ date, classId }) => request('GET', `/timer/audit${q({ date, classId })}`),
    overview: (date) => request('GET', `/timer/overview${q({ date })}`),
    listAbsences: () => request('GET', '/timer/absences'),
    createAbsence: (input) => request('POST', '/timer/absences', input),
    deleteAbsence: async (id) => {
      await request('DELETE', `/timer/absences/${id}`);
    },
    listStudents: () => request('GET', '/timer/students'),
    saveStudent: ({ id, ...input }) => (id ? request('PATCH', `/timer/students/${id}`, input) : request('POST', '/timer/students', input)),
    createStudentAccess: (id, input) => request('POST', `/timer/students/${encodeURIComponent(id)}/access`, input),
    listStudentGroups: () => request('GET', '/timer/student-groups'),
    saveStudentGroup: ({ id, ...input }) => (id ? request('PATCH', `/timer/student-groups/${id}`, input) : request('POST', '/timer/student-groups', input)),
    listWorkouts: (from, to) => request('GET', `/timer/workouts${q({ from, to })}`),
    createWorkout: (input) => request('POST', '/timer/workouts', input),
    cancelWorkout: async (id) => {
      await request('POST', `/timer/workouts/${id}/cancel`);
    },
    studentMe: () => request('GET', '/timer/student/me'),
    changeStudentPassword: (password) => request('POST', '/timer/student/password', { password }),
    studentWorkouts: (from, to) => request('GET', `/timer/student/workouts${q({ from, to })}`),
    markStudentWorkout: (id, done, comment) => request('POST', `/timer/student/workouts/${id}/done`, { done, comment }),
    listVideos: () => request('GET', '/timer/videos'),
    saveVideo: ({ id, ...input }) => (id ? request('PATCH', `/timer/videos/${id}`, input) : request('POST', '/timer/videos', input)),
    listWorkoutComments: (id, as) => request('GET', as === 'student' ? `/timer/student/workouts/${id}/comments` : `/timer/workouts/${id}/comments`),
    addWorkoutComment: (id, as, input) => request('POST', as === 'student' ? `/timer/student/workouts/${id}/comments` : `/timer/workouts/${id}/comments`, input),
    deleteWorkoutComment: (id, as, commentId) => request('DELETE', as === 'student' ? `/timer/student/workouts/${id}/comments/${commentId}` : `/timer/workouts/${id}/comments/${commentId}`),
    studentPrs: () => request('GET', '/timer/student/prs'),
    addStudentPr: (input) => request('POST', '/timer/student/prs', input),
    deleteStudentPr: (id) => request('DELETE', `/timer/student/prs/${encodeURIComponent(id)}`),
    studentScreen: () => request('GET', '/timer/student/screen'),
    openStudentScreen: (state, clientNow) => request('POST', '/timer/student/screen', { state, clientNow }),
    updateStudentScreen: (state, clientNow) => request('PUT', '/timer/student/screen', { state, clientNow }),
    closeStudentScreen: async () => { await request('POST', '/timer/student/screen/close'); },
    viewStudentScreen: (id, token, since) => request('POST', '/timer/screen/view', { id, token, ...(since === undefined ? {} : { since }) }),
    listAccessRequests: (status) => request('GET', `/timer/access-requests${q({ status })}`),
    approveAccessRequest: (id, input) => request('POST', `/timer/access-requests/${encodeURIComponent(id)}/approve`, input),
    dismissAccessRequest: async (id) => {
      await request('POST', `/timer/access-requests/${encodeURIComponent(id)}/dismiss`);
    },
    setMemberAccess: (memberId, status, confirm) => request('POST', `/timer/members/${memberId}/access`, { status, confirm }),
    moveClass: (input) => request('POST', '/timer/classes/move', input),
    previewGrade: (config) => request('POST', '/timer/grade/preview', config),
    createGrade: (config) => request('POST', '/timer/grade', config),
    changeRecurring: (slotId, date, scope, change) => request('POST', `/timer/slots/${slotId}/change`, { date, scope, change }),
    endRecurring: (slotId, date, scope) => request('POST', `/timer/slots/${slotId}/end`, { date, scope }),
    updateSeries: (seriesKey, input) => request('POST', `/timer/series/${encodeURIComponent(seriesKey)}`, input),
    listTemplates: () => request('GET', '/timer/templates'),
    saveTemplate: ({ id, ...input }) => (id ? request('PATCH', `/timer/templates/${id}`, input) : request('POST', '/timer/templates', input)),
    deleteTemplate: async (id) => {
      await request('DELETE', `/timer/templates/${id}`);
    },
    getSettings: () => request('GET', '/timer/settings'),
    putSetting: async (key, value) => {
      await request('PUT', `/timer/settings/${key}`, value);
    },
    displayToday: (roomId) => request('GET', `/timer/display/today${q({ room: roomId })}`),
    displayCampaigns: (roomId) => request('GET', `/timer/display/campaigns${q({ room: roomId })}`),
    logCampaign: async (roomId, entry) => {
      await request('POST', `/timer/display/campaign-log${q({ room: roomId })}`, entry);
    },
    listCampaigns: (from, to) => request('GET', `/timer/campaigns${q({ from, to })}`),
    getCampaign: (id) => request('GET', `/timer/campaigns/${id}`),
    createCampaign: (input) => request('POST', '/timer/campaigns', input),
    updateCampaign: (id, expectedRevision, input) => request('PATCH', `/timer/campaigns/${id}`, { ...input, expectedRevision }),
    cancelCampaign: (id) => request('POST', `/timer/campaigns/${id}/cancel`),
    campaignLog: (id) => request('GET', `/timer/campaigns/${id}/log`),
    resolveVideoLink: (link) => request('POST', '/timer/campaigns/resolve-link', { link }),
    exchangeDisplayLink: (roomId, token) => request('POST', '/timer/display/link-session', { room: roomId, token }),
    getDisplayLink: (roomId) => request('GET', `/timer/rooms/${encodeURIComponent(roomId)}/display-link`),
    setDisplayLinkActive: (roomId, active) => request('POST', `/timer/rooms/${encodeURIComponent(roomId)}/display-link/active`, { active }),
    rotateDisplayLink: (roomId) => request('POST', `/timer/rooms/${encodeURIComponent(roomId)}/display-link/rotate`),
    displayAvatarNotices: (roomId) => request('GET', `/timer/display/avatar-notices${q({ room: roomId })}`),
    logAvatarNotice: async (roomId, entry) => {
      await request('POST', `/timer/display/avatar-log${q({ room: roomId })}`, entry);
    },
    listAvatarNotices: () => request('GET', '/timer/avatar-notices'),
    setAvatarNoticesEnabled: (enabled) => request('PUT', '/timer/avatar-notices/flag', { enabled }),
    createAvatarNotice: (input) => request('POST', '/timer/avatar-notices', input),
    updateAvatarNotice: (id, expectedRevision, input) => request('PATCH', `/timer/avatar-notices/${id}`, { ...input, expectedRevision }),
    setAvatarNoticeStatus: (id, status) => request('POST', `/timer/avatar-notices/${id}/status`, { status }),
    duplicateAvatarNotice: (id) => request('POST', `/timer/avatar-notices/${id}/duplicate`),
    sendAvatarNotice: (id, target) => request('POST', `/timer/avatar-notices/${id}/send`, { ...target, confirm: true }),
    avatarNoticeLog: (id) => request('GET', `/timer/avatar-notices/${id}/log`),
    connectRoom: ({ roomId, asDisplay }, listener) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const path = asDisplay ? `/api/timer/display/ws${q({ room: roomId })}` : `/api/timer/rooms/${roomId}/ws`;
      // TV: plano B por HTTP quando o WebSocket falha (rede que bloqueia WS); ver room-socket.ts.
      const pollUrl = asDisplay ? `${basePath}/api/timer/display/state${q({ room: roomId })}` : undefined;
      return connectRoomSocket(`${protocol}//${window.location.host}${basePath}${path}`, listener, { pollUrl }, browserSocketDeps());
    },
    sendCommand: (roomId, envelope) => request('POST', `/timer/rooms/${roomId}/command`, envelope),
  };
}
