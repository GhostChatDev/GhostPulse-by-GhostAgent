import pg from 'pg';
import { readFileSync } from 'node:fs';

let pool = null;
let schemaReady = null;

export function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  }
  return pool;
}

// Creates the tables on first use (every statement is IF NOT EXISTS, so it is safe to repeat).
export async function ready() {
  const p = getPool();
  if (!schemaReady) {
    const sql = readFileSync(new URL('../migrations/001_init.sql', import.meta.url), 'utf8');
    schemaReady = p.query(sql).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  await schemaReady;
  return p;
}

export async function closePool() {
  if (pool) await pool.end();
  pool = null;
  schemaReady = null;
}
