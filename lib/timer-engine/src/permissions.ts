/**
 * Perfis do Timer. "admin" corresponde à allowlist administrativa já existente
 * (ZERO3_ALLOWED_EMAILS); head_coach e coach vêm do cadastro de profissionais do Timer;
 * "display" é a TV pareada (somente leitura). Nenhum perfil do Timer libera
 * vendas, financeiro ou ocupação: essas rotas continuam exigindo a allowlist.
 */
export const TIMER_ROLES = ["admin", "head_coach", "coach", "display"] as const;
export type TimerRole = (typeof TIMER_ROLES)[number];

export const ROLE_LABELS: Record<TimerRole, string> = {
  admin: "Administrador",
  head_coach: "Head Coach",
  coach: "Coach",
  display: "TV",
};

export const TIMER_PERMISSIONS = [
  "timer.view", // ver programação publicada e aulas
  "timer.view_drafts", // ver rascunhos e notas privadas
  "program.edit", // criar/editar programação diária
  "program.publish", // publicar/retirar publicação
  "class.edit_any", // adaptar qualquer aula
  "class.edit_own", // adaptar a própria aula
  "class.assign", // definir coach/vínculo das aulas
  "session.control", // operar o cronômetro da sala
  "session.override", // assumir/substituir sessão de outro coach
  "library.manage", // gerenciar modelos
  "library.use", // usar/salvar modelos próprios
  "rooms.manage", // salas, dispositivos e pareamento
  "members.manage", // cadastro de profissionais e perfis
  "settings.manage", // configurações administrativas, visuais e de áudio padrão
  "display.read", // leitura pela TV
  "briefing.download", // V1.6: briefing diário em PDF (somente Gestor/admin)
  "students.manage", // alunos, grupos e treinos enviados aos alunos
] as const;
export type TimerPermission = (typeof TIMER_PERMISSIONS)[number];

const MATRIX: Record<TimerRole, readonly TimerPermission[]> = {
  admin: TIMER_PERMISSIONS.filter((p) => p !== "display.read"),
  head_coach: [
    "timer.view",
    "timer.view_drafts",
    "program.edit",
    "program.publish",
    "class.edit_any",
    "class.edit_own",
    "class.assign",
    "session.control",
    "session.override",
    "library.manage",
    "library.use",
    "students.manage",
  ],
  // 29/12/2026: "Área do profissional" (alunos, grupos, treinos de aluno) é só do Head Coach e do administrador.
  coach: ["timer.view", "class.edit_own", "session.control", "library.use"],
  display: ["display.read"],
};

export function can(role: TimerRole | null | undefined, permission: TimerPermission): boolean {
  if (!role) return false;
  return MATRIX[role].includes(permission);
}

export function permissionsFor(role: TimerRole | null | undefined): TimerPermission[] {
  return role ? [...MATRIX[role]] : [];
}
