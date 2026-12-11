import { NextResponse, type NextRequest } from 'next/server';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  backendUrl,
  clearSessionCookies,
  gatewayHeaders,
  rotateRefreshToken,
  secondsUntilExpiry,
  setSessionCookies,
  type TokenPair,
} from '@/lib/auth/session-cookies';

/**
 * Same-origin gateway to the API. The browser never sees access or refresh tokens: they live in
 * HttpOnly cookies and are attached here. Token-issuing endpoints are intercepted so tokens are
 * stored as cookies and stripped from the response body.
 */

export const dynamic = 'force-dynamic';
/** A sleeping API host (free tiers) can take close to a minute to wake up. */
export const maxDuration = 60;

const TOKEN_ISSUING = new Set(['auth/login', 'auth/register', 'auth/accept-invite']);
const PASS_REQUEST_HEADERS = ['content-type', 'accept', 'accept-language', 'range', 'if-none-match'];
const PASS_RESPONSE_HEADERS = ['content-type', 'content-disposition', 'content-length', 'cache-control', 'etag', 'location', 'x-request-id', 'content-range', 'accept-ranges', 'retry-after', 'ratelimit-limit', 'ratelimit-remaining', 'ratelimit-reset'];
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function allowedOrigins(req: NextRequest) {
  const origins = new Set<string>([req.nextUrl.origin]);
  if (process.env.APP_ORIGIN) origins.add(process.env.APP_ORIGIN.replace(/\/$/, ''));
  return origins;
}

function jsonError(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

async function handle(req: NextRequest) {
  const path = req.nextUrl.pathname.replace(/^\/api\/backend\/?/, '');
  if (!path || path.includes('..')) return jsonError(404, 'NOT_FOUND', 'Not found');

  // Cross-site request forgery protection for state-changing requests.
  if (!SAFE_METHODS.has(req.method)) {
    const origin = req.headers.get('origin');
    const fetchSite = req.headers.get('sec-fetch-site');
    if ((origin && !allowedOrigins(req).has(origin)) || fetchSite === 'cross-site') return jsonError(403, 'FORBIDDEN', 'Cross-site requests are not allowed');
  }

  const forwardedFor = [req.headers.get('x-forwarded-for'), req.headers.get('x-real-ip')].filter(Boolean).join(', ') || null;
  const userAgent = req.headers.get('user-agent');
  // The visitor's own address. Vercel sets both headers itself, so visitors cannot forge them there.
  const clientIp = req.headers.get('x-real-ip')?.trim() || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null;
  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  let accessToken = req.cookies.get(ACCESS_COOKIE)?.value;
  let rotated: TokenPair | null = null;
  let sessionLost = false;

  const body = SAFE_METHODS.has(req.method) ? undefined : await req.arrayBuffer();

  // Session endpoints handled by the gateway itself.
  if (path === 'auth/logout') {
    if (refreshToken) {
      await fetch(`${backendUrl()}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...gatewayHeaders(clientIp) }, body: JSON.stringify({ refreshToken }), cache: 'no-store' }).catch(() => undefined);
    }
    const res = new NextResponse(null, { status: 204 });
    clearSessionCookies(res);
    return res;
  }
  if (path === 'auth/refresh') {
    const tokens = refreshToken ? await rotateRefreshToken(refreshToken, forwardedFor, userAgent, clientIp) : null;
    if (!tokens) {
      const res = jsonError(401, 'UNAUTHENTICATED', 'Your session has ended. Please sign in again.');
      clearSessionCookies(res);
      return res;
    }
    const res = new NextResponse(null, { status: 204 });
    setSessionCookies(res, tokens);
    return res;
  }

  // Refresh proactively when the access token is missing or about to expire.
  if (refreshToken && secondsUntilExpiry(accessToken) < 30) {
    rotated = await rotateRefreshToken(refreshToken, forwardedFor, userAgent, clientIp);
    if (rotated) accessToken = rotated.accessToken;
    else {
      accessToken = undefined;
      sessionLost = true;
    }
  }

  const send = (token: string | undefined) => {
    const headers = new Headers();
    for (const name of PASS_REQUEST_HEADERS) {
      const value = req.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (token) headers.set('authorization', `Bearer ${token}`);
    if (forwardedFor) headers.set('x-forwarded-for', forwardedFor);
    if (userAgent) headers.set('user-agent', userAgent);
    for (const [name, value] of Object.entries(gatewayHeaders(clientIp))) headers.set(name, value);
    const requestId = req.headers.get('x-request-id');
    if (requestId) headers.set('x-request-id', requestId);
    return fetch(`${backendUrl()}/${path}${req.nextUrl.search}`, { method: req.method, headers, body, redirect: 'manual', cache: 'no-store' });
  };

  let upstream: Response;
  try {
    upstream = await send(accessToken);
    // The access token may have been rejected (revoked session, rotated secret): try one refresh.
    if (upstream.status === 401 && refreshToken && !rotated && !sessionLost && !TOKEN_ISSUING.has(path)) {
      rotated = await rotateRefreshToken(refreshToken, forwardedFor, userAgent, clientIp);
      if (rotated) upstream = await send(rotated.accessToken);
      else sessionLost = true;
    }
  } catch {
    return jsonError(502, 'UPSTREAM_UNAVAILABLE', 'The learning service is temporarily unavailable. Please try again shortly.');
  }

  // Capture tokens from sign-in responses and keep them out of the browser.
  if (TOKEN_ISSUING.has(path) && upstream.ok) {
    const json = (await upstream.json()) as { data: TokenPair & { user: unknown } };
    const res = NextResponse.json({ data: { user: json.data.user } }, { status: upstream.status });
    setSessionCookies(res, json.data);
    return res;
  }

  const headers = new Headers();
  for (const name of PASS_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, name === 'location' ? rewriteLocation(value) : value);
  }
  if (!headers.has('cache-control')) headers.set('cache-control', 'private, no-store');
  const res = new NextResponse(upstream.body, { status: upstream.status, headers });
  if (rotated) setSessionCookies(res, rotated);
  else if (sessionLost) clearSessionCookies(res);
  return res;
}

/** Redirects back into the API are rewritten to stay on the gateway. */
function rewriteLocation(location: string) {
  const base = backendUrl();
  return location.startsWith(base) ? `/api/backend${location.slice(base.length)}` : location;
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE, handle as HEAD };
