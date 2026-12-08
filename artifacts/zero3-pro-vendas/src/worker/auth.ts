import { verifyJwt } from "@clerk/backend/jwt";
import {
  TokenVerificationError,
  TokenVerificationErrorReason,
} from "@clerk/backend/errors";
import type { AuthContext, WorkerEnv } from "./types";
import { usesClerkUserIds } from "./auth-mode";

const CLERK_PROXY_PATH = "/api/__clerk";

type AuthFailure = {
  ok: false;
  status: number;
  code: string;
  message: string;
  upstreamStatus?: number;
  verificationReason?: string;
  /** Diagnóstico seguro (origem do cookie, kid, iss, motivo) de cada sessão rejeitada. */
  candidates?: string;
};

type AuthValidation =
  | { ok: true; context: AuthContext }
  | AuthFailure;

type EmailValidation =
  | { ok: true; email: string | null; profile?: ClerkProfile }
  | AuthFailure;

/** Perfil mínimo lido do Clerk (cadastro pendente no Timer). Nunca concede acesso por si só. */
export interface ClerkProfile {
  email: string | null;
  emailVerified: boolean;
  username: string | null;
  fullName: string | null;
  createdAt: number | null;
  updatedAt: number | null;
}

function csvSet(value: string | undefined, lowerCase: boolean): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((entry) => (lowerCase ? entry.trim().toLocaleLowerCase("en-US") : entry.trim()))
      .filter(Boolean),
  );
}

const authFailure = (
  status: number,
  code: string,
  message: string,
  upstreamStatus?: number,
  verificationReason?: string,
): AuthFailure => ({
  ok: false,
  status,
  code,
  message,
  ...(upstreamStatus === undefined ? {} : { upstreamStatus }),
  ...(verificationReason === undefined ? {} : { verificationReason }),
});

const verifierInfrastructureReasons = new Set<string>([
  TokenVerificationErrorReason.InvalidSecretKey,
  TokenVerificationErrorReason.RemoteJWKFailedToLoad,
  TokenVerificationErrorReason.RemoteJWKInvalid,
  TokenVerificationErrorReason.RemoteJWKMissing,
  TokenVerificationErrorReason.JWKFailedToResolve,
]);

function safeJwksUpstreamStatus(error: TokenVerificationError): number | undefined {
  const match = /^Error loading Clerk JWKS from https:\/\/\S+ with code=(\d{3})$/.exec(
    error.message,
  );
  if (!match) return undefined;
  const status = Number(match[1]);
  return status >= 100 && status <= 599 ? status : undefined;
}

export function classifyTokenVerificationFailure(error: unknown): AuthFailure {
  if (!(error instanceof TokenVerificationError)) {
    return authFailure(
      503,
      "clerk_verification_unavailable",
      "Não foi possível validar a sessão no momento. Tente novamente mais tarde.",
      undefined,
      "unclassified_verifier_error",
    );
  }

  const verificationReason = error.reason;

  if (verificationReason === TokenVerificationErrorReason.TokenExpired) {
    return authFailure(
      401,
      "session_expired",
      "Sua sessão expirou. Entre novamente.",
      undefined,
      verificationReason,
    );
  }

  if (verifierInfrastructureReasons.has(verificationReason)) {
    return authFailure(
      503,
      "clerk_verification_unavailable",
      "Não foi possível validar a sessão no momento. Tente novamente mais tarde.",
      safeJwksUpstreamStatus(error),
      verificationReason,
    );
  }

  return authFailure(
    401,
    "session_invalid",
    "A sessão não pôde ser validada. Entre novamente.",
    undefined,
    verificationReason,
  );
}

function cookieValue(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

function parseHttpsOrigin(value: string, allowLocalHttp = false): string | null {
  try {
    const parsed = new URL(value);
    const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if (
      (parsed.protocol !== "https:" &&
        !(allowLocalHttp && parsed.protocol === "http:" && isLoopback)) ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function configuredAuthorizedOrigins(value: string | undefined): Set<string> {
  const entries = (value ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  const origins = new Set<string>();
  for (const entry of entries) {
    const origin = parseHttpsOrigin(entry, true);
    if (!origin) return new Set();
    origins.add(origin);
  }
  return origins;
}

function requestOrigin(
  request: Request,
  env: WorkerEnv,
): string | AuthFailure {
  const configuredOrigins = configuredAuthorizedOrigins(env.CLERK_AUTHORIZED_PARTIES);
  if (configuredOrigins.size === 0) {
    return authFailure(
      503,
      "clerk_authorized_parties_missing",
      "As origens autorizadas do Clerk não estão configuradas no Worker.",
    );
  }

  const originHeader = request.headers.get("origin");
  const stateChangingMethod = ["POST", "PUT", "PATCH", "DELETE"].includes(
    request.method.toUpperCase(),
  );
  const hasClerkSessionCookie = Boolean(
    cookieValue(request, "__session") ??
      cookieValue(request, "__session_legacy"),
  );
  if (stateChangingMethod && hasClerkSessionCookie && !originHeader) {
    return authFailure(
      403,
      "request_origin_required",
      "Operações com sessão Clerk por cookie exigem uma origem explícita.",
    );
  }

  let origin: string | null = null;
  if (originHeader) {
    origin = parseHttpsOrigin(originHeader, true);
  } else {
    origin = parseHttpsOrigin(new URL(request.url).origin, true);
  }
  if (!origin || !configuredOrigins.has(origin)) {
    return authFailure(
      403,
      "request_origin_not_authorized",
      "A origem desta requisição não está autorizada.",
    );
  }
  return origin;
}

/**
 * Todos os tokens de sessão Clerk candidatos, em ordem de preferência.
 * Vários Workers do mesmo subdomínio workers.dev (ex.: produção e teste em
 * <conta>.workers.dev) podem compartilhar cookies do Clerk de instâncias diferentes,
 * inclusive dois "__session" com o mesmo nome. Por isso: primeiro os cookies com sufixo
 * da instância (__session_<sufixo>), depois cada "__session" e "__session_legacy", e por
 * fim o bearer. Cada candidato é verificado por assinatura; só o da instância configurada passa.
 */
export function sessionTokenCandidates(request: Request): string[] {
  return sessionCandidatesWithSource(request).map((candidate) => candidate.token);
}

type SessionCandidate = { source: "suffixed" | "plain" | "legacy" | "bearer"; token: string };

function sessionCandidatesWithSource(request: Request): SessionCandidate[] {
  const suffixed: SessionCandidate[] = [];
  const plain: SessionCandidate[] = [];
  const legacy: SessionCandidate[] = [];
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (name !== "__session" && !name.startsWith("__session_")) continue;
    let value: string;
    try {
      value = decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      continue;
    }
    if (!value) continue;
    if (name === "__session") plain.push({ source: "plain", token: value });
    else if (name === "__session_legacy") legacy.push({ source: "legacy", token: value });
    else suffixed.push({ source: "suffixed", token: value });
  }
  const candidates = [...suffixed, ...plain, ...legacy];
  const bearer = request.headers.get("authorization");
  if (bearer?.startsWith("Bearer ")) {
    const value = bearer.slice(7).trim();
    if (value) candidates.push({ source: "bearer", token: value });
  }
  const seen = new Set<string>();
  return candidates
    .filter((candidate) => !seen.has(candidate.token) && Boolean(seen.add(candidate.token)))
    .slice(0, 8);
}

/** Diagnóstico seguro de um token NÃO verificado: só kid e a origem do iss (nunca o token, sub ou e-mail). */
function unverifiedTokenHint(token: string): string {
  try {
    const [rawHeader, rawPayload] = token.split(".");
    const decode = (part: string) =>
      JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    const header = decode(rawHeader ?? "") as { kid?: unknown };
    const payload = decode(rawPayload ?? "") as { iss?: unknown };
    const kid = typeof header.kid === "string" ? header.kid.slice(0, 40) : "?";
    let iss = "?";
    if (typeof payload.iss === "string") {
      try {
        const url = new URL(payload.iss);
        iss = `${url.origin}${url.pathname === "/" ? "" : url.pathname}`.slice(0, 100);
      } catch {
        iss = "invalid";
      }
    }
    return `kid=${kid},iss=${iss}`;
  } catch {
    return "nao-jwt";
  }
}

export function sessionToken(request: Request): string | null {
  // The web app authenticates with Clerk's same-origin session cookie.
  // Prefer it over an incidental Authorization header; bearer remains a fallback
  // for clients that cannot send browser cookies.
  return sessionTokenCandidates(request)[0] ?? null;
}

async function verifiedUserId(
  request: Request,
  jwtKey: string,
  issuer: string,
  authorizedOrigin: string,
): Promise<string | AuthFailure> {
  const candidates = sessionCandidatesWithSource(request);
  if (candidates.length === 0) {
    return authFailure(
      401,
      "session_missing",
      "O Worker não recebeu uma sessão Clerk. Entre novamente.",
    );
  }

  // Com o proxy do próprio Worker (/api/__clerk), o Clerk pode emitir o token com
  // iss = URL do proxy em vez da Frontend API. Aceita só esse proxy, na MESMA origem já
  // autorizada; a assinatura continua exigindo a chave pública da instância (jwtKey).
  const acceptedIssuers = [issuer, `${authorizedOrigin}${CLERK_PROXY_PATH}`];
  let firstFailure: AuthFailure | null = null;
  let expiredFailure: AuthFailure | null = null;
  const hints: string[] = [];
  for (const { source, token } of candidates) {
    let failure: AuthFailure;
    try {
      // verifyJwt (e não verifyToken com jwtKey): o carregador de chave local do
      // verifyToken só entende RSA 2048 (remove um prefixo SPKI fixo) e falha com
      // "token-invalid-signature" em instâncias RSA 3072, como a de teste. verifyJwt
      // importa o PEM inteiro via WebCrypto (spki) e faz as mesmas checagens:
      // assinatura, alg/typ, sub, iss, azp, exp, nbf e iat (com tolerância de relógio).
      // A versão pública retorna as claims ou lança TokenVerificationError.
      const claims = await verifyJwt(token, {
        key: jwtKey,
        issuer: acceptedIssuers,
        authorizedParties: [authorizedOrigin],
      });
      if (
        typeof claims.sub === "string" && claims.sub &&
        typeof claims.sid === "string" && claims.sid.length > 0 &&
        claims.azp === authorizedOrigin && acceptedIssuers.includes(String(claims.iss))
      ) {
        return claims.sub;
      }
      failure = authFailure(401, "session_invalid", "A sessão Clerk não contém um usuário válido. Entre novamente.");
    } catch (error) {
      failure = classifyTokenVerificationFailure(error);
    }
    // Falha de infraestrutura do verificador: não adianta tentar os demais.
    if (failure.status === 503) return failure;
    if (failure.code === "session_expired") expiredFailure ??= failure;
    firstFailure ??= failure;
    hints.push(`${source}:${unverifiedTokenHint(token)}:${failure.verificationReason ?? failure.code}`);
  }
  // Se a sessão desta instância só expirou, o navegador renova; os demais candidatos
  // (de outra instância) não devem mascarar isso.
  return { ...(expiredFailure ?? firstFailure!), candidates: hints.join(" | ") };
}

/**
 * Consulta o usuário na API do Clerk (confirma a instância e a chave secreta).
 * requireVerified=true (produção): exige e-mail principal verificado.
 * requireVerified=false (teste com ZERO3_ALLOWED_USER_IDS): não exige; um e-mail não verificado
 * é descartado (email=null) para nunca servir de identidade (ex.: vínculo de coach por e-mail).
 */
async function verifiedPrimaryEmail(
  userId: string,
  secretKey: string,
  requireVerified = true,
): Promise<EmailValidation> {
  let response: Response;
  try {
    response = await fetch(
      `https://api.clerk.com/v1/users/${encodeURIComponent(userId)}`,
      { headers: { authorization: `Bearer ${secretKey}` } },
    );
  } catch {
    return authFailure(
      503,
      "clerk_unavailable",
      "Não foi possível conectar à API do Clerk para verificar o usuário.",
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      return authFailure(
        503,
        "clerk_secret_rejected",
        "O Clerk rejeitou a chave secreta configurada no Worker.",
        response.status,
      );
    }
    if (response.status === 404) {
      return authFailure(
        401,
        "clerk_instance_mismatch",
        "O usuário da sessão não existe na instância Clerk consultada pelo Worker.",
        response.status,
      );
    }
    if (response.status === 429 || response.status >= 500) {
      return authFailure(
        503,
        "clerk_unavailable",
        "A API do Clerk está temporariamente indisponível.",
        response.status,
      );
    }
    return authFailure(
      502,
      "clerk_user_lookup_failed",
      "O Clerk não conseguiu confirmar o usuário autenticado.",
      response.status,
    );
  }

  let user: {
    username?: unknown;
    first_name?: unknown;
    last_name?: unknown;
    created_at?: unknown;
    updated_at?: unknown;
    primary_email_address_id?: unknown;
    email_addresses?: Array<{
      id?: unknown;
      email_address?: unknown;
      verification?: { status?: unknown } | null;
    }>;
  };
  try {
    user = (await response.json()) as typeof user;
  } catch {
    return authFailure(
      502,
      "clerk_user_response_invalid",
      "O Clerk retornou uma resposta inválida ao consultar o usuário.",
      response.status,
    );
  }

  const primary = user.email_addresses?.find(
    (email) => email.id === user.primary_email_address_id,
  );
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  const fullName = [text(user.first_name), text(user.last_name)].filter(Boolean).join(" ") || null;
  const profile: ClerkProfile = {
    email: typeof primary?.email_address === "string" ? primary.email_address.trim().toLocaleLowerCase("en-US") : null,
    emailVerified: primary?.verification?.status === "verified",
    username: text(user.username),
    fullName,
    createdAt: typeof user.created_at === "number" ? user.created_at : null,
    updatedAt: typeof user.updated_at === "number" ? user.updated_at : null,
  };
  if (
    typeof primary?.email_address !== "string" ||
    primary.verification?.status !== "verified"
  ) {
    if (!requireVerified) return { ok: true, email: null, profile };
    return authFailure(
      403,
      "verified_email_required",
      "A conta Clerk precisa ter um e-mail principal verificado.",
    );
  }
  return {
    ok: true,
    email: primary.email_address.trim().toLocaleLowerCase("en-US"),
    profile,
  };
}

export async function getAuthContext(
  request: Request,
  env: WorkerEnv,
): Promise<AuthValidation> {
  const secretKey = env.CLERK_SECRET_KEY;
  if (!secretKey) {
    return authFailure(
      503,
      "clerk_secret_missing",
      "A chave secreta do Clerk não está configurada no Worker.",
    );
  }

  const jwtKey = env.CLERK_JWT_KEY?.trim();
  if (!jwtKey) {
    return authFailure(
      503,
      "clerk_jwt_key_missing",
      "A chave pública JWT do Clerk não está configurada no Worker.",
    );
  }

  const issuer = parseHttpsOrigin(env.CLERK_ISSUER ?? "");
  if (!issuer) {
    return authFailure(
      503,
      "clerk_issuer_missing_or_invalid",
      "O emissor Clerk não está configurado corretamente no Worker.",
    );
  }

  const authorizedOrigin = requestOrigin(request, env);
  if (typeof authorizedOrigin !== "string") return authorizedOrigin;

  const verifiedId = await verifiedUserId(
    request,
    jwtKey,
    issuer,
    authorizedOrigin,
  );
  if (typeof verifiedId !== "string") return verifiedId;

  // Modo por ID (somente o ambiente de teste define ZERO3_ALLOWED_USER_IDS).
  const allowedUserIds = csvSet(env.ZERO3_ALLOWED_USER_IDS, false);
  if ([...allowedUserIds].some((id) => !/^user_[A-Za-z0-9]+$/.test(id))) {
    return authFailure(
      503,
      "admin_user_ids_invalid",
      "ZERO3_ALLOWED_USER_IDS deve conter apenas Clerk User IDs (user_…) separados por vírgula.",
    );
  }
  const byUserId = usesClerkUserIds(env);

  const emailResult = await verifiedPrimaryEmail(verifiedId, secretKey, !byUserId);
  if (!emailResult.ok) return emailResult;

  const allowedEmails = csvSet(env.ZERO3_ALLOWED_EMAILS, true);
  if (!byUserId && allowedEmails.size === 0) {
    return authFailure(
      503,
      "admin_allowlist_missing",
      "A lista de administradores não está configurada no Worker.",
    );
  }

  const email = emailResult.email;
  return {
    ok: true,
    context: {
      userId: verifiedId,
      email,
      profile: emailResult.profile,
      authorized: byUserId
        ? allowedUserIds.has(verifiedId)
        : email !== null && allowedEmails.has(email),
    },
  };
}

export async function proxyClerkRequest(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  if (!env.CLERK_SECRET_KEY) {
    return Response.json({ error: "Proxy Clerk não configurado." }, { status: 503 });
  }

  const incomingUrl = new URL(request.url);
  const proxyPath = CLERK_PROXY_PATH;
  const upstreamPath = incomingUrl.pathname.slice(proxyPath.length) || "/";
  const upstream = new URL("https://frontend-api.clerk.dev");
  upstream.pathname = upstreamPath;
  upstream.search = incomingUrl.search;
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("Clerk-Proxy-Url", `${incomingUrl.origin}${proxyPath}`);
  headers.set("Clerk-Secret-Key", env.CLERK_SECRET_KEY);

  const clientIp = request.headers.get("cf-connecting-ip");
  if (clientIp) headers.set("X-Forwarded-For", clientIp);

  return fetch(
    new Request(upstream, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      redirect: "manual",
    }),
  );
}
