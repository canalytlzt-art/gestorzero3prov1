-- 0025: troca de senha no primeiro acesso do aluno (aditiva).
-- A senha criada pela equipe (padrão 1234567890) é provisória: o app do aluno pede uma nova
-- antes de mostrar os treinos. 1 = precisa trocar; 0 = já trocou (ou acesso antigo).
ALTER TABLE timer_students ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
