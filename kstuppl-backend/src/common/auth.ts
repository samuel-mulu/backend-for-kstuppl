import type { Request } from 'express';
import type { Role } from '@prisma/client';
import { db } from '../config/db.js';
import { AppError, forbidden, unauthorized } from './errors.js';
import { verifyAccessToken } from './security.js';
import { permissionsFor, type Permission } from './permissions.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  roles: Role[];
  emailVerified: boolean;
  sessionFamilyId: string;
}

export const STAFF_ROLES: Role[] = ['ADMIN', 'SUPER_ADMIN'];
export const isStaff = (user: Pick<AuthUser, 'roles'>) => user.roles.some((r) => STAFF_ROLES.includes(r));
export const hasRole = (user: Pick<AuthUser, 'roles'>, ...roles: Role[]) => user.roles.some((r) => roles.includes(r));

/** Resolves the caller from the bearer token. Returns null for anonymous requests. */
export async function resolveUser(req: Request): Promise<AuthUser | null> {
  const header = req.headers.authorization;
  if (!header) return null;
  const token = /^Bearer (\S+)$/.exec(header)?.[1];
  const claims = token ? verifyAccessToken(token) : null;
  if (!claims) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has expired. Please sign in again.');

  const [user, session] = await Promise.all([
    db.user.findUnique({ where: { id: claims.sub }, include: { roles: { select: { role: true } } } }),
    db.session.findFirst({
      where: { familyId: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    }),
  ]);
  if (!user || !session) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please sign in again.');
  if (user.status !== 'ACTIVE') throw new AppError(403, 'FORBIDDEN', 'This account is suspended');
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    roles: user.roles.map((r) => r.role),
    emailVerified: Boolean(user.emailVerifiedAt),
    sessionFamilyId: claims.sid,
  };
}

export function requireUser(user: AuthUser | null): AuthUser {
  if (!user) throw unauthorized();
  return user;
}

export function requireRoles(user: AuthUser, roles: Role[]) {
  if (!hasRole(user, ...roles)) throw forbidden();
}

export async function requirePermission(user: AuthUser, permission: Permission) {
  const granted = await permissionsFor(user.roles);
  if (!granted.includes(permission)) throw forbidden();
}

export async function can(user: AuthUser | null, permission: Permission) {
  if (!user) return false;
  return (await permissionsFor(user.roles)).includes(permission);
}
