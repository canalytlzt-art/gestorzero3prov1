-- 0018 — Biblioteca de vídeos demonstrativos e comentários nos treinos enviados (28/12/2026).
-- Somente aditiva: duas tabelas novas e uma coluna opcional em timer_workout_assignments.

-- Biblioteca reutilizável: o coach salva "SNATCH" → link uma vez e anexa em qualquer treino.
CREATE TABLE IF NOT EXISTS timer_videos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS timer_videos_title_uq ON timer_videos (title COLLATE NOCASE);

-- Vídeos anexados ao treino enviado (cópia congelada no envio): [{ title, url, blockId, blockLabel }].
ALTER TABLE timer_workout_assignments ADD COLUMN videos_json TEXT;

-- Comentários do treino: gerais (block_id NULL) ou de uma etapa (block_id + block_label).
-- Visíveis para todos os alunos que receberam o treino e para a equipe.
CREATE TABLE IF NOT EXISTS timer_workout_comments (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES timer_workout_assignments(id),
  author_kind TEXT NOT NULL CHECK (author_kind IN ('student', 'staff')),
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  block_id TEXT,
  block_label TEXT,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_workout_comments_assignment_idx ON timer_workout_comments (assignment_id, created_at);
