-- Zero3 PRO Timer V1.4 — migration ADITIVA (somente novas colunas/tabelas; nada é removido).

-- Programação do dia: um treino principal + treinos alternativos na mesma data.
ALTER TABLE timer_programs ADD COLUMN program_kind TEXT NOT NULL DEFAULT 'main'
  CHECK (program_kind IN ('main', 'alternative'));
-- Dados existentes: um único principal por data (preferência: não arquivado, publicado, mais antigo).
UPDATE timer_programs SET program_kind = 'alternative'
WHERE id <> (
  SELECT p2.id FROM timer_programs p2
  WHERE p2.program_date = timer_programs.program_date
  ORDER BY (p2.status = 'archived'), (p2.status <> 'published'), p2.created_at, p2.id
  LIMIT 1
);

-- Grade: período de validade da recorrência, capacidade e lote de criação (série).
ALTER TABLE timer_class_slots ADD COLUMN start_date TEXT;
ALTER TABLE timer_class_slots ADD COLUMN end_date TEXT;
ALTER TABLE timer_class_slots ADD COLUMN capacity INTEGER CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 500);
ALTER TABLE timer_class_slots ADD COLUMN series_id TEXT;
CREATE INDEX IF NOT EXISTS timer_class_slots_series_idx ON timer_class_slots(series_id);

-- Aula: capacidade/inscritos informados manualmente e exclusão lógica (preserva histórico).
ALTER TABLE timer_class_instances ADD COLUMN capacity INTEGER CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 500);
ALTER TABLE timer_class_instances ADD COLUMN enrolled_count INTEGER CHECK (enrolled_count IS NULL OR enrolled_count >= 0);
ALTER TABLE timer_class_instances ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1));

-- Professores: modalidade e observações.
ALTER TABLE timer_members ADD COLUMN modality TEXT;
ALTER TABLE timer_members ADD COLUMN notes TEXT;

-- Férias, afastamentos e substituições por período.
CREATE TABLE IF NOT EXISTS timer_member_absences (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES timer_members(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL CHECK (length(start_date) = 10),
  end_date TEXT NOT NULL CHECK (length(end_date) = 10),
  reason TEXT NOT NULL DEFAULT 'ferias' CHECK (reason IN ('ferias', 'afastamento', 'outro')),
  substitute_member_id TEXT REFERENCES timer_members(id) ON DELETE SET NULL,
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_member_absences_member_idx ON timer_member_absences(member_id, start_date);
