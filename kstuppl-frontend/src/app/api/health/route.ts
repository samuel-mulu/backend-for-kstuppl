/** Liveness probe for the web server. It does not call the API, so it stays cheap. */
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ data: { status: 'ok' } }, { headers: { 'Cache-Control': 'no-store' } });
}
