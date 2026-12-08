-- Zero3 PRO Timer V1.6 — migration ADITIVA: campanhas de imagem/vídeo na TV e registro de exibição.
-- Reversão: tabelas novas, ignoradas pelo código anterior (podem permanecer ou ser removidas com DROP TABLE).
CREATE TABLE IF NOT EXISTS timer_tv_campaigns (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  kind TEXT NOT NULL CHECK (kind IN ('image', 'youtube')),
  image_data TEXT,
  image_width INTEGER,
  image_height INTEGER,
  youtube_id TEXT,
  rooms_json TEXT NOT NULL DEFAULT '[]',
  show_date TEXT NOT NULL CHECK (length(show_date) = 10),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  duration_sec INTEGER,
  during_workout INTEGER NOT NULL DEFAULT 0 CHECK (during_workout IN (0, 1)),
  cancelled_at TEXT,
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS timer_tv_campaigns_date_idx ON timer_tv_campaigns(show_date, start_time);

CREATE TABLE IF NOT EXISTS timer_tv_campaign_log (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  device_id TEXT,
  play_key TEXT NOT NULL,
  event TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS timer_tv_campaign_log_campaign_idx ON timer_tv_campaign_log(campaign_id, created_at);
CREATE INDEX IF NOT EXISTS timer_tv_campaign_log_room_idx ON timer_tv_campaign_log(room_id, created_at);
