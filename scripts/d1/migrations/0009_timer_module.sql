-- Zero3 PRO Timer — migration aditiva. Não altera nem lê tabelas existentes.
-- Datas civis: TEXT YYYY-MM-DD (America/Sao_Paulo). Horários: TEXT HH:MM. Instantes: TEXT ISO UTC.

-- Profissionais com acesso ao Timer (head_coach/coach). Administradores continuam
-- vindo da allowlist ZERO3_ALLOWED_EMAILS e não precisam de cadastro aqui.
CREATE TABLE IF NOT EXISTS timer_members (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('head_coach', 'coach')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS timer_members_email_uq ON timer_members(email);

-- Salas (inicialmente uma; o modelo já suporta várias).
CREATE TABLE IF NOT EXISTS timer_rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Grade semanal recorrente (ex.: segunda 06:00, coach A).
CREATE TABLE IF NOT EXISTS timer_class_slots (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES timer_rooms(id) ON DELETE RESTRICT,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time TEXT NOT NULL CHECK (length(start_time) = 5),
  duration_min INTEGER NOT NULL CHECK (duration_min BETWEEN 5 AND 240),
  title TEXT NOT NULL,
  default_coach_id TEXT REFERENCES timer_members(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_class_slots_weekday_idx ON timer_class_slots(weekday, active);

-- Programação diária (treinamento base). Rascunho nunca é público.
CREATE TABLE IF NOT EXISTS timer_programs (
  id TEXT PRIMARY KEY,
  program_date TEXT NOT NULL CHECK (length(program_date) = 10),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  publish_at TEXT,
  content_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_programs_date_idx ON timer_programs(program_date, status);

-- Instância de aula: execução individual de um horário em uma data.
-- override_json NULL = usa a programação vinculada; preenchido = adaptação só desta aula.
CREATE TABLE IF NOT EXISTS timer_class_instances (
  id TEXT PRIMARY KEY,
  class_date TEXT NOT NULL CHECK (length(class_date) = 10),
  slot_id TEXT REFERENCES timer_class_slots(id) ON DELETE SET NULL,
  room_id TEXT NOT NULL REFERENCES timer_rooms(id) ON DELETE RESTRICT,
  start_time TEXT NOT NULL CHECK (length(start_time) = 5),
  duration_min INTEGER NOT NULL CHECK (duration_min BETWEEN 5 AND 240),
  title TEXT NOT NULL,
  coach_id TEXT REFERENCES timer_members(id) ON DELETE SET NULL,
  program_id TEXT REFERENCES timer_programs(id) ON DELETE SET NULL,
  override_json TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'done', 'cancelled')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  started_snapshot_json TEXT,
  started_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_class_instances_date_idx ON timer_class_instances(class_date, start_time);
CREATE UNIQUE INDEX IF NOT EXISTS timer_class_instances_slot_date_uq
  ON timer_class_instances(slot_id, class_date) WHERE slot_id IS NOT NULL;

-- Registro operacional mínimo de sessões (sem resultados de atletas).
CREATE TABLE IF NOT EXISTS timer_sessions (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  class_instance_id TEXT REFERENCES timer_class_instances(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('class', 'quick')),
  title TEXT NOT NULL,
  started_by TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT,
  end_status TEXT CHECK (end_status IS NULL OR end_status IN ('finished', 'cancelled', 'replaced')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_sessions_created_idx ON timer_sessions(created_at);

-- Biblioteca opcional: só recebe itens salvos explicitamente.
CREATE TABLE IF NOT EXISTS timer_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  content_json TEXT NOT NULL,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  kind TEXT NOT NULL DEFAULT 'workout' CHECK (kind IN ('workout', 'quick_timer')),
  owner_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- TVs pareadas. O token nunca é armazenado em claro (apenas SHA-256).
CREATE TABLE IF NOT EXISTS timer_devices (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES timer_rooms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  revoked_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS timer_devices_token_uq ON timer_devices(token_hash);

-- Códigos temporários de pareamento (expiram; não dão acesso administrativo).
CREATE TABLE IF NOT EXISTS timer_pairing_codes (
  code TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL,
  device_id TEXT,
  device_token TEXT,
  expires_at TEXT NOT NULL,
  claimed_at TEXT,
  -- SHA-256 da origem (IP) para limitar tentativas; o IP nunca é guardado em claro.
  origin_hash TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_pairing_codes_origin_idx ON timer_pairing_codes(origin_hash, created_at);

-- Configurações do Timer (áudio padrão, avisos institucionais, exibição).
CREATE TABLE IF NOT EXISTS timer_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
