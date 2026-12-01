/**
 * SOMENTE PRÉVIA LOCAL (`vite serve` com VITE_ZERO3_DEMO=1).
 *
 * Responde /api/* com a LÓGICA REAL do Worker (handleSalesRequest / handleOccupancyRequest)
 * sobre um SQLite em memória (node:sqlite) com as migrations reais de scripts/d1/migrations
 * e dados FICTÍCIOS gerados pelos próprios handlers. Sem banco remoto, sem Clerk, sem rede.
 * O usuário fictício é tratado como autorizado apenas neste servidor local.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin, ViteDevServer } from 'vite';

type Row = Record<string, unknown>;
type Handler = (request: Request, env: unknown, auth: unknown, path: string) => Promise<Response | null>;

interface Ctx {
  env: { DB: unknown };
  sales: Handler;
  occupancy: Handler;
  routeError: (error: unknown, request?: Request) => Response;
}

const AUTH = { userId: 'demo-user', email: 'demo@exemplo.invalid', authorized: true };
const ORIGIN = 'http://127.0.0.1';

// ------------------------------------------------------------------ adaptador D1 → node:sqlite
function createD1(db: import('node:sqlite').DatabaseSync) {
  const norm = (v: unknown) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
  const plain = (r: unknown) => ({ ...(r as Row) });
  class Stmt {
    constructor(
      readonly sql: string,
      readonly params: unknown[] = [],
    ) {}
    bind(...values: unknown[]) {
      return new Stmt(this.sql, values.map(norm));
    }
    private st() {
      return db.prepare(this.sql);
    }
    async first<T>(column?: string): Promise<T | null> {
      const row = this.st().get(...(this.params as never[]));
      if (!row) return null;
      return (column ? ((row as Row)[column] ?? null) : plain(row)) as T;
    }
    async all() {
      return { success: true, results: this.st().all(...(this.params as never[])).map(plain), meta: { changes: 0 } };
    }
    async run() {
      if (/\breturning\b/i.test(this.sql)) {
        const results = this.st().all(...(this.params as never[])).map(plain);
        return { success: true, results, meta: { changes: results.length } };
      }
      const info = this.st().run(...(this.params as never[]));
      return { success: true, results: [], meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    }
    async raw() {
      return this.st().all(...(this.params as never[])).map((r) => Object.values(r as Row));
    }
  }
  return {
    prepare: (sql: string) => new Stmt(sql),
    async batch(statements: Stmt[]) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of statements) out.push(/^\s*(select|with)\b/i.test(s.sql) ? await s.all() : await s.run());
        db.exec('COMMIT');
        return out;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    async exec(sql: string) {
      db.exec(sql);
      return { success: true };
    },
  };
}

// ------------------------------------------------------------------ dados fictícios
function seededRandom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const spDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

async function seed(ctx: Ctx) {
  const call = async (handler: Handler, method: string, p: string, body?: unknown) => {
    const request = new Request(`${ORIGIN}/api${p}`, {
      method,
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const response = await handler(request, ctx.env, AUTH, p);
    if (!response || response.status >= 400) {
      throw new Error(`[demo-api] seed ${method} ${p} → ${response?.status}: ${await response?.text()}`);
    }
    return response.json() as Promise<Row>;
  };
  const rand = seededRandom(20261201);
  const today = spDate(new Date());

  const modalityNames = ['CrossFit', 'Funcional', 'LPO', 'Open Box'];
  const modalities: Record<string, string> = {};
  for (const name of modalityNames) {
    const m = await call(ctx.occupancy, 'POST', '/occupancy/modalities', { name });
    modalities[name] = String(m.id);
  }

  const products = [
    { name: 'Plano Mensal CrossFit', price: 34900, modality: 'CrossFit', weight: 30 },
    { name: 'Plano Trimestral CrossFit', price: 94900, modality: 'CrossFit', weight: 14 },
    { name: 'Plano Semestral CrossFit', price: 174900, modality: 'CrossFit', weight: 6 },
    { name: 'Funcional Mensal', price: 24900, modality: 'Funcional', weight: 14 },
    { name: 'LPO Mensal', price: 27900, modality: 'LPO', weight: 6 },
    { name: 'Diária Drop-in', price: 6000, modality: 'Open Box', weight: 12 },
    { name: 'Avaliação Física', price: 12000, modality: null, weight: 6 },
  ];
  for (const p of products) {
    await call(ctx.sales, 'POST', '/products', {
      name: p.name,
      suggestedPriceCents: p.price,
      isActive: true,
      modalityId: p.modality ? modalities[p.modality] : null,
      idempotencyKey: crypto.randomUUID(),
    });
  }
  const totalWeight = products.reduce((s, p) => s + p.weight, 0);
  const pick = () => {
    let r = rand() * totalWeight;
    for (const p of products) if ((r -= p.weight) <= 0) return p;
    return products[0];
  };

  // Vendas dos últimos ~4 meses (somente nomes fictícios).
  const start = addDays(today, -120);
  for (let date = start; date <= today; date = addDays(date, 1)) {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    // Sempre há vendas hoje, para o mês atual (padrão do Scoreboard) não abrir vazio.
    const count = date === today ? 5 : weekday === 0 ? 0 : Math.floor(rand() * (weekday === 6 ? 2 : 4));
    for (let i = 0; i < count; i += 1) {
      const p = pick();
      await call(ctx.sales, 'POST', '/sales', {
        saleDate: date,
        productName: p.name,
        quantity: 1,
        unitAmountCents: rand() < 0.15 ? Math.round(p.price * 0.9) : p.price,
        customerName: `Cliente Demo ${String(Math.floor(rand() * 900) + 100)}`,
        notes: null,
        idempotencyKey: crypto.randomUUID(),
      });
    }
  }

  // Metas mensais e contratos ativos (mês atual e 3 anteriores).
  const months = [3, 2, 1, 0].map((back) => {
    const [y, m] = today.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 - back, 1));
    return d.toISOString().slice(0, 7);
  });
  let active = 182;
  for (const month of months) {
    await call(ctx.sales, 'PUT', '/sales-goals', { month, productName: null, targetCents: 2_200_000, idempotencyKey: crypto.randomUUID() });
    await call(ctx.sales, 'PUT', '/sales-goals', { month, productName: 'Plano Mensal CrossFit', targetCents: 900_000, idempotencyKey: crypto.randomUUID() });
    active += Math.floor(rand() * 12) - 3;
    await call(ctx.sales, 'PUT', `/sales/active-contracts/${month}`, { activeCount: active, targetCount: 200, notes: null });
  }

  // Check-in: registros diários das aulas nas últimas 6 semanas.
  const classes: Array<[string, string, string, number]> = [
    ['06:00', '07:00', 'CrossFit', 16],
    ['07:00', '08:00', 'CrossFit', 16],
    ['12:00', '13:00', 'Funcional', 14],
    ['18:00', '19:00', 'CrossFit', 18],
    ['19:00', '20:00', 'LPO', 12],
  ];
  for (let date = addDays(today, -42); date < today; date = addDays(date, 1)) {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (weekday === 0) continue;
    const todays = weekday === 6 ? [['09:00', '10:30', 'Open Box', 24] as [string, string, string, number]] : classes;
    for (const [startTime, endTime, modality, capacity] of todays) {
      const base = startTime === '18:00' ? 0.85 : startTime === '06:00' ? 0.7 : 0.55;
      const presences = Math.max(2, Math.min(capacity + 2, Math.round(capacity * (base + (rand() - 0.5) * 0.35))));
      await call(ctx.occupancy, 'POST', '/occupancy', {
        kind: 'daily',
        period: date,
        modalityId: modalities[modality],
        modalityName: modality,
        presences,
        capacity,
        aggregatorPresences: Math.floor(rand() * 4),
        startTime,
        endTime,
        className: modality,
        notes: null,
      });
    }
  }
}

// ------------------------------------------------------------------ servidor
function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function init(server: ViteDevServer): Promise<Ctx> {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  const migrationsDir = path.resolve(server.config.root, '../../scripts/d1/migrations');
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(path.join(migrationsDir, file), 'utf8'));
  }
  const sales = (await server.ssrLoadModule('/src/worker/sales.ts')) as { handleSalesRequest: Handler };
  const occupancy = (await server.ssrLoadModule('/src/worker/occupancy.ts')) as { handleOccupancyRequest: Handler };
  const http = (await server.ssrLoadModule('/src/worker/http.ts')) as { routeError: Ctx['routeError'] };
  const ctx: Ctx = { env: { DB: createD1(db) }, sales: sales.handleSalesRequest, occupancy: occupancy.handleOccupancyRequest, routeError: http.routeError };
  const started = Date.now();
  await seed(ctx);
  server.config.logger.info(`[demo-api] SQLite em memória pronto com dados fictícios (${Date.now() - started} ms).`);
  return ctx;
}

export function zero3DemoApi(): Plugin {
  let ready: Promise<Ctx> | null = null;
  return {
    name: 'zero3-demo-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = new URL(req.url ?? '/', ORIGIN);
        const base = (server.config.base || '/').replace(/\/$/, '');
        const pathname = base && url.pathname.startsWith(base) ? url.pathname.slice(base.length) : url.pathname;
        if (pathname !== '/api' && !pathname.startsWith('/api/')) return next();
        const send = async (response: Response) => {
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        };
        const apiPath = pathname.slice(4) || '/';
        if (apiPath === '/access-status') return send(Response.json({ authorized: true, code: 'authorized' }));
        if (apiPath === '/healthz') return send(Response.json({ status: 'ok' }));
        if (apiPath.startsWith('/timer')) {
          // O Timer da prévia usa o backend de demonstração no navegador.
          return send(Response.json({ error: 'Timer da prévia roda no navegador.' }, { status: 404 }));
        }
        let request: Request | undefined;
        try {
          const ctx = await (ready ??= init(server));
          const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
          request = new Request(url.toString(), {
            method: req.method,
            headers: Object.fromEntries(Object.entries(req.headers).filter(([, v]) => typeof v === 'string')) as Record<string, string>,
            ...(body && body.length ? { body } : {}),
          });
          const response =
            (await ctx.sales(request, ctx.env, AUTH, apiPath)) ??
            (await ctx.occupancy(request, ctx.env, AUTH, apiPath)) ??
            Response.json({ error: 'Rota não encontrada.', code: 'route_not_found' }, { status: 404 });
          return send(response);
        } catch (error) {
          server.config.logger.error(`[demo-api] ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
          const ctx = await ready?.catch(() => null);
          return send(ctx ? ctx.routeError(error, request) : Response.json({ error: 'Falha ao preparar a API da prévia.' }, { status: 500 }));
        }
      });
    },
  };
}
