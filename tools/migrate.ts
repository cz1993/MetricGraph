import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';

export const migrationUpPath = resolve(process.cwd(), 'db/migrations/0001_initial.sql');
export const migrationDownPath = resolve(process.cwd(), 'db/migrations/0001_initial.down.sql');

export async function readMigration(direction: 'up' | 'down'): Promise<string> {
  return readFile(direction === 'up' ? migrationUpPath : migrationDownPath, 'utf8');
}

async function main(): Promise<void> {
  const direction = process.argv[2] === 'down' ? 'down' : 'up';
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required for database migration commands.');
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await pool.query(await readMigration(direction));
    process.stdout.write(`MetricGraph migration ${direction} completed.\n`);
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
