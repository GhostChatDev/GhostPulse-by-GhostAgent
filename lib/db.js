import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';

let pool = null;
let schemaReady = null;

const MIGRATIONS = new URL('../migrations/', import.meta.url);

export function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  }
  return pool;
}

// Every .sql file in migrations/, in name order (001_, 002_, ...).
export function migrationFiles() {
  return readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
}

// Runs every migration in order. Each statement is IF NOT EXISTS / OR REPLACE, so it is safe to repeat.
export async function runMigrations(p = getPool()) {
  for (const file of migrationFiles()) {
    await p.query(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
  }
}

// Creates and updates the tables on first use.
export async function ready() {
  const p = getPool();
  if (!schemaReady) {
    schemaReady = runMigrations(p).catch((error) => {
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
