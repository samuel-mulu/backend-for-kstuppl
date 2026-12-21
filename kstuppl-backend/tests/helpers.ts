import supertest from 'supertest';
import { vi } from 'vitest';
import { createApp } from '../src/app.js';

export const app = createApp();
export const api = supertest(app);

export const OWNER = { email: 'owner@kstuppl.test', password: 'Owner-Test-Credential-2026!' };

export interface Session {
  token: string;
  refreshToken: string;
  user: { id: string; roles: string[]; email: string };
}

export async function login(email: string, password: string): Promise<Session> {
  const res = await api.post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.data.accessToken, refreshToken: res.body.data.refreshToken, user: res.body.data.user };
}

let phoneSeq = 0;
export const nextPhone = () => `0911${String(++phoneSeq).padStart(6, '0')}`;
/** Contact details every new account must provide. */
export async function contact() {
  const res = await api.get('/api/v1/office');
  return { phone: nextPhone(), branchId: (res.body.data.branches as { id: string; name: string }[]).find((b) => b.name === 'Online')!.id };
}

export async function register(name: string, email: string, password = 'Learner-Pass-2026', extra: { phone?: string; branchId?: string } = {}) {
  const res = await api.post('/api/v1/auth/register').send({ name, email, password, ageConfirmed: true, ...(await contact()), ...extra });
  if (res.status !== 201) throw new Error(`Registration failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.data.accessToken as string, refreshToken: res.body.data.refreshToken as string, user: res.body.data.user } as Session;
}

export const bearer = (s: Session) => ({ Authorization: `Bearer ${s.token}` });

/** YouTube oEmbed is an external service; tests answer it locally. Unknown IDs behave as removed videos. */
export function mockYouTube(available: string[]) {
  const realFetch = globalThis.fetch;
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('https://www.youtube.com/oembed')) {
      const id = new URL(decodeURIComponent(new URL(url).searchParams.get('url') ?? '')).searchParams.get('v') ?? '';
      if (!available.includes(id)) return new Response('Not Found', { status: 404 });
      return new Response(JSON.stringify({ title: `Video ${id}`, author_name: 'Test Channel', thumbnail_url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(input, init);
  });
}

export const tokenFrom = (url: string) => new URL(url).searchParams.get('token')!;
