/**
 * Creates the super administrator from ADMIN_EMAIL / ADMIN_PASSWORD, or resets it if it already
 * exists: new password, account re-activated, email marked verified, roles restored, and every
 * signed-in session ended. Touches nothing else in the database.
 *
 *   npm run seed:admin
 *
 * Uses DATABASE_URL from the environment (.env). To reset the admin of the live site, run it on
 * your computer with DATABASE_URL pointing at the production database.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { z } from 'zod';

const db = new PrismaClient();

async function main() {
  const email = z.string().email('Set ADMIN_EMAIL to a valid email address').parse(process.env.ADMIN_EMAIL).toLowerCase();
  const password = z.string().min(16, 'ADMIN_PASSWORD must be at least 16 characters').parse(process.env.ADMIN_PASSWORD);
  if (/^replace|^change|password/i.test(password)) throw new Error('Set a real ADMIN_PASSWORD (it must not contain the word "password")');

  const host = new URL(process.env.DATABASE_URL ?? 'postgres://unset').hostname;
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const now = new Date();

  const result = await db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email } });
    const user = existing
      ? await tx.user.update({
          where: { id: existing.id },
          data: { passwordHash, status: 'ACTIVE', emailVerifiedAt: existing.emailVerifiedAt ?? now, ageConfirmedAt: existing.ageConfirmedAt ?? now },
        })
      : await tx.user.create({
          data: { email, name: 'Platform Owner', passwordHash, emailVerifiedAt: now, ageConfirmedAt: now, learnerProfile: { create: {} } },
        });
    for (const role of ['SUPER_ADMIN', 'STUDENT'] as const) {
      await tx.userRole.upsert({ where: { userId_role: { userId: user.id, role } }, create: { userId: user.id, role }, update: {} });
    }
    // Anyone still signed in with the old password is signed out.
    const ended = existing ? (await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } })).count : 0;
    await tx.auditLog.create({ data: { actorId: null, action: existing ? 'admin.password_reset' : 'admin.created', entityType: 'User', entityId: user.id, metadata: { via: 'seed:admin', sessionsEnded: ended } } });
    return { created: !existing, ended };
  });

  console.log(
    result.created
      ? `Super administrator created: ${email} (database ${host})`
      : `Super administrator reset: ${email} (database ${host}). New password set, ${result.ended} session(s) signed out.`,
  );
  console.log('Sign in with ADMIN_EMAIL and ADMIN_PASSWORD from your environment.');
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof z.ZodError ? error.issues.map((i) => i.message).join('\n') : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
