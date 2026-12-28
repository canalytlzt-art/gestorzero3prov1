-- 28/12/2026: alunos, grupos e treinos enviados pelos professores (app do aluno).
-- Migração aditiva: nenhuma tabela ou coluna existente é alterada.

-- Aluno cadastrado no Gestor pelo e-mail. O vínculo com a conta Clerk acontece no primeiro login
-- com esse e-mail verificado (ou na aprovação de um cadastro pendente como "Aluno").
CREATE TABLE IF NOT EXISTS timer_students (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  clerk_instance TEXT,
  clerk_user_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS timer_students_email_uq ON timer_students(email COLLATE NOCASE);
CREATE UNIQUE INDEX IF NOT EXISTS timer_students_clerk_uq ON timer_students(clerk_instance, clerk_user_id) WHERE clerk_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS timer_student_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS timer_student_group_members (
  group_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  PRIMARY KEY (group_id, student_id)
);
CREATE INDEX IF NOT EXISTS timer_student_group_members_student_idx ON timer_student_group_members(student_id);

-- Treino enviado para um aluno ou um grupo, para uma data (America/Sao_Paulo).
CREATE TABLE IF NOT EXISTS timer_workout_assignments (
  id TEXT PRIMARY KEY,
  workout_date TEXT NOT NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  content_json TEXT,
  target_type TEXT NOT NULL CHECK (target_type IN ('student', 'group')),
  target_id TEXT NOT NULL,
  target_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_by TEXT,
  created_by_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_workout_assignments_date_idx ON timer_workout_assignments(workout_date);

-- Destinatários congelados no envio (mudar o grupo depois não altera o histórico) e conclusão.
CREATE TABLE IF NOT EXISTS timer_workout_recipients (
  assignment_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  done_at TEXT,
  comment TEXT,
  PRIMARY KEY (assignment_id, student_id)
);
CREATE INDEX IF NOT EXISTS timer_workout_recipients_student_idx ON timer_workout_recipients(student_id);
