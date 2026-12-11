import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

/**
 * Prepares the isolated test database: applies migrations, empties every table and re-runs the
 * seed. It refuses to touch any database whose name does not end in `_test`.
 */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://kstuppl:local_password@localhost:5432/kstuppl_test';
  const env = { ...process.env, DATABASE_URL: url, ADMIN_EMAIL: 'owner@kstuppl.test', ADMIN_PASSWORD: 'Owner-Test-Credential-2026!', JWT_ACCESS_SECRET: 'test-only-secret-that-is-long-enough-1234567890', NODE_ENV: 'test' };
  execSync('npx prisma migrate deploy', { env, stdio: 'pipe' });

  const db = new PrismaClient({ datasourceUrl: url });
  try {
    const [{ name }] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    if (!name.endsWith('_test')) throw new Error(`Refusing to clear database "${name}": test databases must end in _test`);
    const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    if (tables.length) await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  } finally {
    await db.$disconnect();
  }
  execSync('npx tsx prisma/seed.ts', { env, stdio: 'pipe' });
  rmSync('./.test-storage', { recursive: true, force: true });
}
