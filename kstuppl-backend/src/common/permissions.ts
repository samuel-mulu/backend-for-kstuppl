import type { Role } from '@prisma/client';
import { db } from '../config/db.js';

import { ADMIN_ASSIGNABLE, REGISTRAR_ASSIGNABLE, SUPER_ADMIN_ONLY, type Permission } from './permission-catalog.js';

export * from './permission-catalog.js';

export type ConfigurableRole = Extract<Role, 'ADMIN' | 'REGISTRAR'>;
const ASSIGNABLE: Record<ConfigurableRole, readonly string[]> = { ADMIN: ADMIN_ASSIGNABLE, REGISTRAR: REGISTRAR_ASSIGNABLE };

let cache: { expires: number; roles: Record<ConfigurableRole, Set<string>> } | undefined;

export async function rolePermissions(role: ConfigurableRole): Promise<Set<string>> {
  if (cache && cache.expires > Date.now()) return cache.roles[role];
  const rows = await db.rolePermission.findMany({ where: { role: { in: ['ADMIN', 'REGISTRAR'] } } });
  const pick = (r: ConfigurableRole) => new Set(rows.filter((x) => x.role === r && ASSIGNABLE[r].includes(x.permission)).map((x) => x.permission));
  cache = { expires: Date.now() + 30_000, roles: { ADMIN: pick('ADMIN'), REGISTRAR: pick('REGISTRAR') } };
  return cache.roles[role];
}

export function invalidatePermissionCache() {
  cache = undefined;
}

export async function permissionsFor(roles: Role[]): Promise<Permission[]> {
  if (roles.includes('SUPER_ADMIN')) return [...ADMIN_ASSIGNABLE, ...(Object.keys(SUPER_ADMIN_ONLY) as Permission[])];
  const granted = new Set<string>();
  for (const role of ['ADMIN', 'REGISTRAR'] as const) {
    if (roles.includes(role)) for (const p of await rolePermissions(role)) granted.add(p);
  }
  return [...granted] as Permission[];
}
