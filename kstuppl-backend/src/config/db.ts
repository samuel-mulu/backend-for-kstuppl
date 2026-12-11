import { Prisma, PrismaClient } from '@prisma/client';
import { env } from './env.js';

export const db = new PrismaClient({
  datasourceUrl: env.DATABASE_URL,
  log: env.isProduction ? ['error'] : ['warn', 'error'],
});

export type Tx = Prisma.TransactionClient;

/**
 * Serialises concurrent operations on the same logical key (for example user+course) inside a
 * transaction. The lock is released automatically when the transaction ends.
 */
export async function lockKey(tx: Tx, ...parts: string[]) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${parts.join(':')}, 0))`;
}
