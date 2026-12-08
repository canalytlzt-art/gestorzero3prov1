-- V1.5 (8/12/2026): cadastro pelo Clerk, aprovação de profissionais e remarcação de aulas.
-- Migração aditiva: nenhuma coluna ou tabela existente é removida ou reescrita.

-- Cadastros recebidos do Clerk (webhook ou primeira sessão), um por instância + usuário.
-- status: pending (aguarda o administrador), approved (vinculado a timer_members),
-- dismissed (recusado). Bloqueio e exclusão ficam no próprio profissional (timer_members.status).
CREATE TABLE IF NOT EXISTS timer_access_requests (
  clerk_instance TEXT NOT NULL,
  clerk_user_id TEXT NOT NULL,
  email TEXT,
  username TEXT,
  full_name TEXT,
  signed_up_at TEXT,
  -- updated_at do perfil no Clerk (ms): evita que um evento antigo sobrescreva um mais novo.
  profile_version INTEGER NOT NULL DEFAULT 0,
  clerk_deleted INTEGER NOT NULL DEFAULT 0 CHECK (clerk_deleted IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'dismissed')),
  member_id TEXT,
  source TEXT NOT NULL DEFAULT 'webhook' CHECK (source IN ('webhook', 'session')),
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (clerk_instance, clerk_user_id)
);
CREATE INDEX IF NOT EXISTS timer_access_requests_status_idx ON timer_access_requests(status, created_at);

-- Idempotência do webhook (reentrega do mesmo svix-id não reaplica o evento).
CREATE TABLE IF NOT EXISTS timer_webhook_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL
);

-- Vínculo do profissional com a conta Clerk (instância + user_id) e situação do acesso.
-- status: active | blocked (reversível) | deleted (fora dos selecionáveis; histórico preservado).
ALTER TABLE timer_members ADD COLUMN clerk_instance TEXT;
ALTER TABLE timer_members ADD COLUMN clerk_user_id TEXT;
ALTER TABLE timer_members ADD COLUMN access_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE timer_members ADD COLUMN status_changed_at TEXT;
ALTER TABLE timer_members ADD COLUMN status_changed_by TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS timer_members_clerk_uq ON timer_members(clerk_instance, clerk_user_id) WHERE clerk_user_id IS NOT NULL;

-- Remarcação: a aula nova aponta para a original (que fica oculta e cancelada).
ALTER TABLE timer_class_instances ADD COLUMN moved_from_id TEXT;
