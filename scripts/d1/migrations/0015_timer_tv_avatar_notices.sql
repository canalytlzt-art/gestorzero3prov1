-- Zero3 PRO Timer — migration ADITIVA: avisos da TV com avatares (Gabriel/Guilherme).
-- Desligado por flag (timer_settings.avatar_notices = {"enabled": false} por padrão: ausência = desligado).
-- Reversão: tabelas novas, ignoradas pelo código anterior (podem permanecer ou ser removidas com DROP TABLE).
CREATE TABLE IF NOT EXISTS timer_tv_avatar_notices (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'paused', 'ended')),
  start_date TEXT NOT NULL CHECK (length(start_date) = 10),
  end_date TEXT,
  -- Campos do aviso (texto, agenda, janelas, destino, elenco) validados pelo motor.
  payload_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS timer_tv_avatar_notices_status_idx ON timer_tv_avatar_notices(status, start_date);

-- "Enviar agora": cada envio é uma ocorrência própria com destino conferido e validade curta.
CREATE TABLE IF NOT EXISTS timer_tv_avatar_sends (
  id TEXT PRIMARY KEY,
  notice_id TEXT NOT NULL,
  occurrence_key TEXT NOT NULL UNIQUE,
  rooms_json TEXT NOT NULL DEFAULT '[]',
  devices_json TEXT NOT NULL DEFAULT '[]',
  start_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_tv_avatar_sends_exp_idx ON timer_tv_avatar_sends(expires_ms);

-- Registro: criado/editado/programado/pausado/encerrado/enviado (admin) e exibido/expirado/falhou (TV).
CREATE TABLE IF NOT EXISTS timer_tv_avatar_log (
  id TEXT PRIMARY KEY,
  notice_id TEXT NOT NULL,
  occurrence_key TEXT,
  room_id TEXT,
  device_id TEXT,
  target TEXT,
  event TEXT NOT NULL,
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('user', 'device', 'system')),
  actor_name TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_tv_avatar_log_notice_idx ON timer_tv_avatar_log(notice_id, created_at);
-- Só a confirmação de render da TV conta como "exibido", uma vez por aviso + ocorrência + destino.
CREATE UNIQUE INDEX IF NOT EXISTS timer_tv_avatar_log_displayed_uq ON timer_tv_avatar_log(notice_id, occurrence_key, target) WHERE event = 'displayed';
