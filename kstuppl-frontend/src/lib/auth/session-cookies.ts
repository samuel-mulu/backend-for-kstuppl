import type { NextResponse } from 'next/server';

export const ACCESS_COOKIE = 'kst_access';
export const REFRESH_COOKIE = 'kst_refresh';
/** Readable marker so the edge proxy and the client can tell a session might exist. Carries no secret. */
export const SESSION_HINT_COOKIE = 'kst_session';

const REFRESH_MAX_AGE = 30 * 24 * 60 * 60;
const secure = () => (process.env.COOKIE_SECURE ?? (process.env.NODE_ENV === 'production' ? 'true' : 'false')) === 'true';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number;
}

export function backendUrl() {
  return (process.env.BACKEND_URL ?? 'http://127.0.0.1:4000/api/v1').replace(/\/$/, '');
}

/**
 * Proves to the API that a request comes from this gateway and reports the visitor's IP, so rate
 * limits and the audit log see real visitors rather than this server (needed when the API runs on
 * another host, such as Render behind Vercel). Requires the same GATEWAY_SECRET on both sides.
 */
export function gatewayHeaders(clientIp?: string | null): Record<string, string> {
  const secret = process.env.GATEWAY_SECRET;
  if (!secret) return {};
  return clientIp ? { 'x-gateway-secret': secret, 'x-client-ip': clientIp } : { 'x-gateway-secret': secret };
}

export function setSessionCookies(res: NextResponse, tokens: TokenPair) {
  const base = { httpOnly: true, secure: secure(), sameSite: 'lax' as const, path: '/' };
  res.cookies.set(ACCESS_COOKIE, tokens.accessToken, { ...base, maxAge: tokens.accessTokenExpiresIn });
  res.cookies.set(REFRESH_COOKIE, tokens.refreshToken, { ...base, path: '/api/backend', maxAge: REFRESH_MAX_AGE });
  res.cookies.set(SESSION_HINT_COOKIE, '1', { httpOnly: false, secure: secure(), sameSite: 'lax', path: '/', maxAge: REFRESH_MAX_AGE });
}

export function clearSessionCookies(res: NextResponse) {
  res.cookies.set(ACCESS_COOKIE, '', { path: '/', maxAge: 0 });
  res.cookies.set(REFRESH_COOKIE, '', { path: '/api/backend', maxAge: 0 });
  res.cookies.set(SESSION_HINT_COOKIE, '', { path: '/', maxAge: 0 });
}

/** Seconds until a JWT expires, read without verification (the backend verifies every request). */
export function secondsUntilExpiry(token: string | undefined) {
  if (!token) return -1;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp?: number };
    return payload.exp ? payload.exp - Math.floor(Date.now() / 1000) : -1;
  } catch {
    return -1;
  }
}

const inflight = new Map<string, Promise<TokenPair | null>>();

/**
 * Rotates a refresh token. Concurrent requests from the same browser share one rotation so the
 * backend never sees the same token twice (which it would treat as reuse).
 */
export function rotateRefreshToken(refreshToken: string, forwardedFor: string | null, userAgent: string | null, clientIp: string | null = null) {
  const existing = inflight.get(refreshToken);
  if (existing) return existing;
  const promise = (async () => {
    try {
      const res = await fetch(`${backendUrl()}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}), ...(userAgent ? { 'User-Agent': userAgent } : {}), ...gatewayHeaders(clientIp) },
        body: JSON.stringify({ refreshToken }),
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { data: TokenPair };
      return body.data;
    } catch {
      return null;
    } finally {
      setTimeout(() => inflight.delete(refreshToken), 10_000);
    }
  })();
  inflight.set(refreshToken, promise);
  return promise;
}
