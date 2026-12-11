import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request, RequestHandler } from 'express';
import { env } from '../config/env.js';

const secret = env.GATEWAY_SECRET ? Buffer.from(env.GATEWAY_SECRET) : null;

function fromGateway(req: Request) {
  const given = req.get('x-gateway-secret');
  if (!secret || !given) return false;
  const candidate = Buffer.from(given);
  return candidate.length === secret.length && timingSafeEqual(candidate, secret);
}

/**
 * When the web application runs on another host (Vercel in front of Render), every request
 * reaches the API from the gateway's servers. Requests proven to come from the gateway carry the
 * visitor's IP in `x-client-ip`; it replaces `req.ip` so rate limits, sessions and the audit log
 * see the real visitor. Anyone else calling the API directly cannot set their IP this way.
 */
export const gatewayClient: RequestHandler = (req, res, next) => {
  if (fromGateway(req)) {
    res.locals.gateway = true;
    const ip = req.get('x-client-ip')?.trim();
    if (ip && isIP(ip)) Object.defineProperty(req, 'ip', { value: ip, configurable: true });
    else res.locals.gatewayServer = true; // server-side rendering: no visitor behind it
  }
  next();
};
