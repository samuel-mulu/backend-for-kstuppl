import { NextResponse, type NextRequest } from 'next/server';

/**
 * Edge routing guard. It only checks that a session may exist so visitors are sent to sign in
 * before loading private screens; every API call is still authorised by the backend.
 */
const PRIVATE_PREFIXES = ['/learning', '/learn/', '/account', '/notifications', '/instructor', '/admin', '/onboarding', '/checkout'];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isPrivate = PRIVATE_PREFIXES.some((p) => pathname === p.replace(/\/$/, '') || pathname.startsWith(p.endsWith('/') ? p : `${p}/`) || pathname === p);
  if (isPrivate && !req.cookies.get('kst_session')) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|icon.svg|favicon.ico|robots.txt|sitemap.xml|brand|images).*)'],
};
