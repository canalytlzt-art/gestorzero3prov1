-- Zero3 PRO Timer V1.6 — migration ADITIVA (somente novas colunas; nada é removido nem reescrito).
-- Presença confirmada por ocorrência de aula, separada de capacidade e de inscritos/reservas.
-- NULL = não informado (diferente de 0). Não altera occupancy_records (fonte oficial do Gestor).
-- Reversão: colunas opcionais, ignoradas pelo código anterior.
ALTER TABLE timer_class_instances ADD COLUMN present_count INTEGER CHECK (present_count IS NULL OR present_count BETWEEN 0 AND 5000);
ALTER TABLE timer_class_instances ADD COLUMN present_by TEXT;
ALTER TABLE timer_class_instances ADD COLUMN present_by_name TEXT;
ALTER TABLE timer_class_instances ADD COLUMN present_at TEXT;
-- Revisão própria da ficha de presença (concorrência sem sobrescrita silenciosa).
ALTER TABLE timer_class_instances ADD COLUMN attendance_rev INTEGER NOT NULL DEFAULT 0;

-- Observações: técnica (treino, adaptações, alunos) ou operacional (sala, equipamento, horário).
ALTER TABLE timer_class_notes ADD COLUMN kind TEXT NOT NULL DEFAULT 'operacional' CHECK (kind IN ('tecnica', 'operacional'));
