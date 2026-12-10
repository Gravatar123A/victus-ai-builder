import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { initDb, closeDb } from './pg.js';
import { logger } from '../logger.js';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Apply the schema. The SQL is written to be idempotent (CREATE TABLE IF NOT EXISTS), so this runs
 * safely on every boot. A real migration tool can layer on later; the contract is "schema.sql is the
 * desired state".
 */
export async function migrate(databaseUrl: string): Promise<void> {
  initDb(databaseUrl);
  // In prod the .sql is copied to dist/store by the Dockerfile; in dev it is read from src.
  const candidates = [
    join(here, 'schema.sql'),
    join(here, '..', '..', 'src', 'store', 'schema.sql'),
  ];
  let sql: string | undefined;
  for (const path of candidates) {
    try {
      sql = readFileSync(path, 'utf8');
      break;
    } catch {
      // try the next candidate
    }
  }
  if (!sql) {
    throw new Error(`schema.sql not found (looked in: ${candidates.join(', ')})`);
  }
  const { getPool } = await import('./pg.js');
  await getPool().query(sql);
  logger.info('database schema applied');
}

/** CLI entry: `node dist/store/migrate.js` or `npm run migrate`. */
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    logger.error('DATABASE_URL is required to migrate');
    process.exit(1);
  }
  await migrate(url);
  await closeDb();
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((err) => {
    logger.error({ err }, 'migration failed');
    process.exit(1);
  });
}
