import type { Prisma } from '@prisma/client';
import { db, type Tx } from '../config/db.js';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string | null;
}

/** Records a security- or business-relevant action. Pass a transaction client to keep it atomic. */
export async function audit(entry: AuditEntry, client: Tx | typeof db = db) {
  await client.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      metadata: entry.metadata,
      ipAddress: entry.ipAddress ?? null,
    },
  });
}
