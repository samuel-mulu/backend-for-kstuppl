import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { db } from '../../config/db.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { branchScope, type AuthUser } from '../../common/auth.js';
import { OFFICE_PERMISSIONS, permissionsFor } from '../../common/permissions.js';
import { LIVE_TICKET_SECONDS, signLiveTicket, verifyLiveTicket } from '../../common/security.js';
import { subscribe } from './bus.js';

/** Connections are renewed this often, so a removed role or ended session stops receiving events. */
const MAX_CONNECTION_MS = 30 * 60_000;

export const createTicket = (user: AuthUser) => ({ ticket: signLiveTicket(user.id, user.sessionFamilyId), url: env.API_PUBLIC_URL, expiresIn: LIVE_TICKET_SECONDS });

/** The rooms an account may listen to, decided by the server from the current database state. */
export async function roomsFor(ticket: unknown): Promise<string[] | null> {
  const claims = typeof ticket === 'string' ? verifyLiveTicket(ticket) : null;
  if (!claims) return null;
  const [user, session] = await Promise.all([
    db.user.findUnique({ where: { id: claims.sub }, select: { status: true, staffBranchId: true, roles: { select: { role: true } } } }),
    db.session.findFirst({ where: { familyId: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } }),
  ]);
  if (user?.status !== 'ACTIVE' || !session) return null;
  const roles = user.roles.map((r) => r.role);
  const rooms = [`user:${claims.sub}`];
  const permissions = await permissionsFor(roles);
  if (OFFICE_PERMISSIONS.some((p) => permissions.includes(p))) {
    const limit = branchScope({ roles, staffBranchId: user.staffBranchId });
    rooms.push('staff', limit ? `staff:${limit}` : 'staff:all');
  }
  return rooms;
}

/**
 * Live updates. The browser connects straight to the API with a one-minute ticket because it never
 * sees the session cookie. Events only name what changed; data still comes from the protected API,
 * and pages also check every minute, so losing this connection never shows wrong information.
 */
export function attachRealtime(server: HttpServer) {
  const io = new Server(server, { path: '/live', serveClient: false, cors: { origin: env.APP_ORIGIN }, maxHttpBufferSize: 10_000, pingInterval: 25_000 });
  io.use((socket, next) => {
    roomsFor((socket.handshake.auth as { ticket?: unknown }).ticket)
      .then(async (rooms) => {
        if (!rooms) return next(new Error('Ticket is invalid or expired'));
        await socket.join(rooms);
        next();
      })
      .catch((err: unknown) => {
        logger.error({ err }, 'Live connection failed');
        next(new Error('Live updates are unavailable'));
      });
  });
  io.on('connection', (socket) => {
    const timer = setTimeout(() => socket.disconnect(true), MAX_CONNECTION_MS);
    socket.on('disconnect', () => clearTimeout(timer));
  });
  const unsubscribe = subscribe(({ topic, branchId, userId }) => {
    const rooms = userId ? [`user:${userId}`] : branchId ? ['staff:all', `staff:${branchId}`] : ['staff'];
    io.to(rooms).emit('changed', topic);
  });
  return {
    close: async () => {
      unsubscribe();
      await io.close();
    },
  };
}
