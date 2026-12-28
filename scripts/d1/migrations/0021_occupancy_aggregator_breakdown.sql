-- Detalhamento opcional das presenças de agregadores por plataforma (TotalPass, Gympass, ClassPass).
-- Migration só aditiva: registros antigos continuam com o total em aggregator_presences e os três
-- campos novos nulos ("não detalhado"). Quando o detalhamento existe, os três campos são preenchidos
-- (zero é permitido) e a soma precisa ser igual ao total de agregadores, que continua dentro das
-- presenças pela regra da migration 0004.
ALTER TABLE occupancy_records
  ADD COLUMN totalpass_presences INTEGER
  CHECK (
    totalpass_presences IS NULL
    OR (totalpass_presences >= 0 AND totalpass_presences <= 2147483647)
  );

ALTER TABLE occupancy_records
  ADD COLUMN gympass_presences INTEGER
  CHECK (
    gympass_presences IS NULL
    OR (gympass_presences >= 0 AND gympass_presences <= 2147483647)
  );

ALTER TABLE occupancy_records
  ADD COLUMN classpass_presences INTEGER
  CHECK (
    (
      classpass_presences IS NULL
      AND totalpass_presences IS NULL
      AND gympass_presences IS NULL
    )
    OR (
      classpass_presences >= 0
      AND classpass_presences <= 2147483647
      AND totalpass_presences IS NOT NULL
      AND gympass_presences IS NOT NULL
      AND aggregator_presences IS NOT NULL
      AND aggregator_presences = totalpass_presences + gympass_presences + classpass_presences
    )
  );
