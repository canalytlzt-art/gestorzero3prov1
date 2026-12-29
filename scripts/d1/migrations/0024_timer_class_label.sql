-- 0024 (aditiva): descrição editável do horário da aula (ex.: "Turma das 7h").
-- NULL = padrão (a TV mostra só o horário e a modalidade). O vínculo do treino continua em program_id;
-- o modo de vínculo (automático com o treino principal do dia ou manual) fica em timer_settings.workout_link.
ALTER TABLE timer_class_instances ADD COLUMN display_label TEXT;
