import type { Role } from '@prisma/client';
import { db } from '../config/db.js';

import { ADMIN_ASSIGNABLE, SUPER_ADMIN_ONLY, type Permission } from './permission-catalog.js';

export * from './permission-catalog.js';

let cache: { expires: number; admin: Set<string> } | undefined;

export async function adminPermissions(): Promise<Set<string>> {
  if (cache && cache.expires > Date.now()) return cache.admin;
  const rows = await db.rolePermission.findMany({ where: { role: 'ADMIN' } });
  cache = { expires: Date.now() + 30_000, admin: new Set(rows.map((r) => r.permission)) };
  return cache.admin;
}

export function invalidatePermissionCache() {
  cache = undefined;
}

export async function permissionsFor(roles: Role[]): Promise<Permission[]> {
  if (roles.includes('SUPER_ADMIN')) return [...ADMIN_ASSIGNABLE, ...(Object.keys(SUPER_ADMIN_ONLY) as Permission[])];
  if (roles.includes('ADMIN')) return [...(await adminPermissions())] as Permission[];
  return [];
}
