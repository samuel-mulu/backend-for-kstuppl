/**
 * Prepares the isolated end-to-end database used by the Playwright suite: creates it if needed,
 * applies migrations, empties every table and seeds the super administrator.
 *
 * It refuses to touch any database whose name does not end in `_test`, so it can never clear the
 * development or production database.
 *
 *   E2E_DATABASE_URL=postgresql://user:pass@localhost:5432/kstuppl_e2e_test npx tsx scripts/prepare-e2e-db.ts
 */
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const url = process.env.E2E_DATABASE_URL ?? 'postgresql://kstuppl:local_password@localhost:5432/kstuppl_e2e_test';
const target = new URL(url);
const name = target.pathname.replace(/^\//, '');
if (!/^[a-z0-9_]+_test$/.test(name)) throw new Error(`Refusing to prepare "${name}": end-to-end databases must be named *_test`);

// Create the database through the maintenance connection when it does not exist yet.
const maintenance = new URL(url);
maintenance.pathname = '/postgres';
const admin = new PrismaClient({ datasourceUrl: maintenance.toString() });
try {
  const exists = await admin.$queryRaw<{ n: number }[]>`SELECT 1 AS n FROM pg_database WHERE datname = ${name}`;
  if (!exists.length) await admin.$executeRawUnsafe(`CREATE DATABASE "${name}" ENCODING 'UTF8' TEMPLATE template0`);
} finally {
  await admin.$disconnect();
}

const env = { ...process.env, DATABASE_URL: url };
execSync('npx prisma migrate deploy', { env, stdio: 'pipe' });

const db = new PrismaClient({ datasourceUrl: url });
try {
  const [{ current }] = await db.$queryRaw<{ current: string }[]>`SELECT current_database() AS current`;
  if (!current.endsWith('_test')) throw new Error(`Refusing to clear database "${current}"`);
  const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
} finally {
  await db.$disconnect();
}

execSync('npx tsx prisma/seed.ts', { env, stdio: 'pipe' });
if (process.env.LOCAL_STORAGE_DIR) rmSync(process.env.LOCAL_STORAGE_DIR, { recursive: true, force: true });
console.log(`Prepared ${name}`);
