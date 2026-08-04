import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg, { type Pool } from 'pg';

export const migrationDirectory = resolve(process.cwd(), 'db/migrations');

async function migrationNames(direction: 'up' | 'down'): Promise<string[]> {
  return (await readdir(migrationDirectory))
    .filter((name) =>
      direction === 'up'
        ? /^\d+_.+\.sql$/.test(name) && !name.endsWith('.down.sql')
        : /^\d+_.+\.down\.sql$/.test(name),
    )
    .sort((left, right) =>
      direction === 'up' ? left.localeCompare(right) : right.localeCompare(left),
    );
}

export async function readMigration(direction: 'up' | 'down'): Promise<string> {
  const names = await migrationNames(direction);
  return (
    await Promise.all(names.map((name) => readFile(resolve(migrationDirectory, name), 'utf8')))
  ).join('\n');
}

function version(name: string): string {
  return name.replace(/\.down\.sql$|\.sql$/g, '');
}

async function hasMigrationTable(pool: Pool): Promise<boolean> {
  const result = await pool.query<{ name: string | null }>(
    "SELECT to_regclass('public.schema_migrations')::text AS name",
  );
  return Boolean(result.rows[0]?.name);
}

export async function runMigrations(pool: Pool, direction: 'up' | 'down'): Promise<string[]> {
  const applied: string[] = [];
  for (const name of await migrationNames(direction)) {
    const migrationVersion = version(name);
    const tableExists = await hasMigrationTable(pool);
    if (direction === 'up' && tableExists) {
      const exists = await pool.query<{ exists: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = $1) AS exists',
        [migrationVersion],
      );
      if (exists.rows[0]?.exists) continue;
    }
    if (direction === 'down') {
      if (!tableExists) continue;
      const exists = await pool.query<{ exists: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = $1) AS exists',
        [migrationVersion],
      );
      if (!exists.rows[0]?.exists) continue;
    }
    await pool.query(await readFile(resolve(migrationDirectory, name), 'utf8'));
    applied.push(migrationVersion);
  }
  return applied;
}

async function main(): Promise<void> {
  const direction = process.argv[2] === 'down' ? 'down' : 'up';
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required for database migration commands.');
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const applied = await runMigrations(pool, direction);
    process.stdout.write(
      `MetricGraph migration ${direction} completed (${applied.length ? applied.join(', ') : 'no changes'}).\n`,
    );
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
