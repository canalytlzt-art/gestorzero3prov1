-- Zero3 PRO Timer V1.5 — migration ADITIVA (somente novas colunas/tabelas; nada é removido nem reescrito).
-- Reversão: as colunas novas são opcionais e ignoradas pelo código anterior; as tabelas novas podem
-- permanecer (ou ser removidas com DROP TABLE) sem afetar dados existentes.

-- Aula: quem fez a última adaptação de etapas ("Alterado pelo profissional ...").
ALTER TABLE timer_class_instances ADD COLUMN override_by TEXT;
ALTER TABLE timer_class_instances ADD COLUMN override_by_name TEXT;
ALTER TABLE timer_class_instances ADD COLUMN override_at TEXT;

-- Observações de aula (privadas; nunca vão para a TV).
CREATE TABLE IF NOT EXISTS timer_class_notes (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_class_notes_class_idx ON timer_class_notes(class_id, created_at);

-- Registro de auditoria (gravado pelo sistema; separado das observações).
CREATE TABLE IF NOT EXISTS timer_audit_log (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT,
  room_id TEXT,
  class_date TEXT,
  class_ids TEXT NOT NULL DEFAULT '[]',
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT
);
CREATE INDEX IF NOT EXISTS timer_audit_log_date_idx ON timer_audit_log(class_date, created_at);
CREATE INDEX IF NOT EXISTS timer_audit_log_created_idx ON timer_audit_log(created_at);
