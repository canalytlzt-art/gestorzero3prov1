-- Zero3 PRO Timer — migration ADITIVA: link fixo de exibição (Tela da TV) por sala.
-- Não guarda segredo: o token do link é derivado no servidor (HMAC de sala + versão).
-- "version" sobe ao gerar novo link (invalida o anterior); "active" = 0 bloqueia a exibição por link.
-- Pareamento legado (timer_devices / timer_pairing_codes) continua intacto.
-- Reversão: tabela nova, ignorada pelo código anterior (pode permanecer ou ser removida com DROP TABLE).
CREATE TABLE IF NOT EXISTS timer_display_links (
  room_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

-- Salas já existentes ganham a Tela da TV sem serem recriadas (uma linha por sala, sem duplicar).
INSERT OR IGNORE INTO timer_display_links (room_id, version, active, created_at, updated_at, updated_by)
SELECT id, 1, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration:0016' FROM timer_rooms;
