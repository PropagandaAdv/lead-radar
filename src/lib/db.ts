import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { env } from './env';

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

type G = typeof globalThis & { __vhDb?: Promise<Db> };

async function migrate(db: Db) {
  await db.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const dir = join(process.cwd(), 'migrations');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const done = await db.query('select 1 from schema_migrations where name = $1', [file]);
    if (done.rows.length) continue;
    const sql = readFileSync(join(dir, file), 'utf8');
    // PGlite e pg gestiscono entrambi script multi-statement solo senza parametri.
    await (db as unknown as { exec?: (s: string) => Promise<unknown> }).exec?.(sql) ?? (await db.query(sql));
    await db.query('insert into schema_migrations(name) values ($1)', [file]);
  }
}

async function open(): Promise<Db> {
  if (env.databaseUrl) {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: env.databaseUrl, max: 5 });
    const db: Db = { query: (t, p) => pool.query(t, p as unknown[]) as never };
    await migrate(db);
    return db;
  }
  // Sviluppo e test: Postgres incorporato, nessuna chiave né server.
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.NODE_ENV === 'test' ? undefined : join(process.cwd(), '.data', 'pglite');
  if (dir) mkdirSync(dir, { recursive: true });
  const lite = new PGlite(dir);
  await lite.waitReady;
  const db = lite as unknown as Db;
  await migrate(db);
  return db;
}

export function getDb(): Promise<Db> {
  const g = globalThis as G;
  g.__vhDb ??= open();
  return g.__vhDb;
}

/** Solo per i test: database nuovo e isolato. */
export async function freshTestDb(): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = new PGlite();
  await lite.waitReady;
  const db = lite as unknown as Db;
  await migrate(db);
  return db;
}
