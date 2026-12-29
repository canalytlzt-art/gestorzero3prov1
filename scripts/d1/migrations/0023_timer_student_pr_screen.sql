-- 0023 — App do aluno: PR (repetição máxima) e tela temporária da TV do aluno (29/12/2026).
-- Somente aditiva: duas tabelas novas; nenhuma tabela ou coluna existente é alterada.
-- Reversão: as tabelas são ignoradas pelo código anterior (podem ficar ou sair com DROP TABLE).

-- Registros de PR do aluno. Carga em gramas inteiras (load_g); NULL = PR de repetições (ginástica).
-- movement_id vem do catálogo de PR do motor (lib/timer-engine/src/student.ts).
CREATE TABLE IF NOT EXISTS timer_student_prs (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  movement_id TEXT NOT NULL,
  load_g INTEGER CHECK (load_g IS NULL OR (load_g > 0 AND load_g <= 600000)),
  reps INTEGER NOT NULL DEFAULT 1 CHECK (reps >= 1 AND reps <= 500),
  record_date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_student_prs_student_idx ON timer_student_prs (student_id, movement_id, record_date);

-- Cronômetro do aluno espelhado numa TV por link temporário (3 h). O D1 não guarda segredo:
-- o token do link é HMAC do id da tela (mesma chave dos links de TV). state_json é o estado
-- validado pelo motor (treino público + relógio). client_offset_ms corrige o relógio do celular.
CREATE TABLE IF NOT EXISTS timer_student_screens (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  client_offset_ms INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS timer_student_screens_student_idx ON timer_student_screens (student_id, expires_at);
