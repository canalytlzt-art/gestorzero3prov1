export interface D1Result<T = unknown> {
  success: boolean;
  results?: T[];
  meta?: {
    changes?: number;
    last_row_id?: number;
    duration?: number;
  };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(columnName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  raw<T = unknown[]>(): Promise<T[]>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<D1Result>;
}

export interface WorkerAssets {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  DB: D1Database;
  ASSETS: WorkerAssets;
  /**
   * Durable Object das salas do Timer. Opcional: sem o binding (ex.: wrangler.jsonc de
   * produção, que ainda não foi alterado), as rotas de sessão ao vivo respondem 503.
   */
  TIMER_ROOM?: import("./timer/runtime-types").DurableObjectNamespaceLike;
  CLERK_SECRET_KEY?: string;
  CLERK_JWT_KEY?: string;
  CLERK_ISSUER?: string;
  ZERO3_ALLOWED_EMAILS?: string;
  /**
   * Somente ambiente de TESTE (gestorzero3prov1): lista de Clerk User IDs (user_…) autorizados.
   * Quando definida, a autorização é pelo ID e o e-mail verificado deixa de ser obrigatório.
   * A produção não define esta variável e mantém a regra por e-mail verificado.
   */
  ZERO3_ALLOWED_USER_IDS?: string;
  /** JSON cadastrado pelo administrador: Clerk User ID → ID interno de timer_members. */
  ZERO3_TIMER_MEMBER_IDS?: string;
  CLERK_AUTHORIZED_PARTIES?: string;
  /** Segredo de assinatura do webhook do Clerk (whsec_…), configurado como secret do Worker. */
  CLERK_WEBHOOK_SIGNING_SECRET?: string;
  /** Opcional: chave dedicada dos links de TV. Sem ela, deriva de CLERK_SECRET_KEY (ver display-links.ts). */
  ZERO3_TV_LINK_KEY?: string;
}

export interface AuthContext {
  userId: string;
  email: string | null;
  /** Perfil Clerk lido na validação (usado só para registrar cadastro pendente). */
  profile?: import("./auth").ClerkProfile;
  authorized: boolean;
}
