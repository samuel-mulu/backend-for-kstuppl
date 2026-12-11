import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z, type ZodTypeAny } from 'zod';
import type { Role } from '@prisma/client';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { requirePermission, requireRoles, requireUser, resolveUser, type AuthUser } from './auth.js';
import type { Permission } from './permissions.js';

type AuthMode = 'public' | 'optional' | 'user' | readonly Role[];
type UserFor<A> = A extends 'public' | 'optional' ? AuthUser | null : AuthUser;
type Infer<T> = T extends ZodTypeAny ? z.infer<T> : Record<string, never>;

export interface RouteSpec<A extends AuthMode, B, Q, P> {
  summary: string;
  description?: string;
  auth: A;
  permission?: Permission;
  body?: B;
  query?: Q;
  params?: P;
  status?: number;
  /** The handler writes the response itself (files, redirects). */
  raw?: boolean;
  middleware?: RequestHandler[];
}

export interface Ctx<A, B, Q, P> {
  req: Request;
  res: Response;
  user: UserFor<A>;
  body: Infer<B>;
  query: Infer<Q>;
  params: Infer<P>;
}

export class Page<T> {
  constructor(
    public readonly items: T[],
    public readonly total: number,
    public readonly page: number,
    public readonly limit: number,
  ) {}
  toJSON() {
    return { data: this.items, meta: { page: this.page, limit: this.limit, total: this.total, totalPages: Math.max(1, Math.ceil(this.total / this.limit)) } };
  }
}

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const paging = (q: { page: number; limit: number }) => ({ skip: (q.page - 1) * q.limit, take: q.limit });

export const uuid = z.string().uuid();
export const idParams = z.object({ id: uuid });
export const params = <K extends string>(...keys: K[]) => z.object(Object.fromEntries(keys.map((k) => [k, uuid])) as Record<K, typeof uuid>);
export const searchText = z.string().trim().max(120).optional();

// ─── OpenAPI registry ───
interface DocEntry {
  method: string;
  path: string;
  tag: string;
  summary: string;
  description?: string;
  auth: AuthMode;
  permission?: Permission;
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
  status: number;
}
export const apiDocs: DocEntry[] = [];

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

export class ApiRouter {
  readonly router = Router();
  constructor(private readonly tag: string) {}

  private add<const A extends AuthMode, B extends ZodTypeAny | undefined, Q extends ZodTypeAny | undefined, P extends ZodTypeAny | undefined>(
    method: Method,
    path: string,
    spec: RouteSpec<A, B, Q, P>,
    handler: (ctx: Ctx<A, B, Q, P>) => unknown,
  ) {
    apiDocs.push({ method, path, tag: this.tag, summary: spec.summary, description: spec.description, auth: spec.auth, permission: spec.permission, body: spec.body, query: spec.query, params: spec.params, status: spec.status ?? (method === 'post' ? 201 : 200) });
    const run: RequestHandler = async (req, res) => {
      let user = spec.auth === 'public' ? null : await resolveUser(req);
      if (spec.auth !== 'public' && spec.auth !== 'optional') {
        user = requireUser(user);
        if (Array.isArray(spec.auth)) requireRoles(user, spec.auth as Role[]);
      }
      if (spec.permission) await requirePermission(requireUser(user), spec.permission);
      const ctx = {
        req,
        res,
        user,
        body: spec.body ? spec.body.parse(req.body ?? {}) : {},
        query: spec.query ? spec.query.parse(req.query) : {},
        params: spec.params ? spec.params.parse(req.params) : {},
      } as Ctx<A, B, Q, P>;
      const result = await handler(ctx);
      if (spec.raw || res.headersSent) return;
      if (result === undefined) {
        res.sendStatus(204);
        return;
      }
      if (result instanceof Page) {
        res.status(200).json(result.toJSON());
        return;
      }
      res.status(spec.status ?? (method === 'post' ? 201 : 200)).json({ data: result });
    };
    this.router[method](path, ...(spec.middleware ?? []), run);
    return this;
  }

  get = <const A extends AuthMode, B extends ZodTypeAny | undefined = undefined, Q extends ZodTypeAny | undefined = undefined, P extends ZodTypeAny | undefined = undefined>(path: string, spec: RouteSpec<A, B, Q, P>, h: (ctx: Ctx<A, B, Q, P>) => unknown) => this.add('get', path, spec, h);
  post = <const A extends AuthMode, B extends ZodTypeAny | undefined = undefined, Q extends ZodTypeAny | undefined = undefined, P extends ZodTypeAny | undefined = undefined>(path: string, spec: RouteSpec<A, B, Q, P>, h: (ctx: Ctx<A, B, Q, P>) => unknown) => this.add('post', path, spec, h);
  put = <const A extends AuthMode, B extends ZodTypeAny | undefined = undefined, Q extends ZodTypeAny | undefined = undefined, P extends ZodTypeAny | undefined = undefined>(path: string, spec: RouteSpec<A, B, Q, P>, h: (ctx: Ctx<A, B, Q, P>) => unknown) => this.add('put', path, spec, h);
  patch = <const A extends AuthMode, B extends ZodTypeAny | undefined = undefined, Q extends ZodTypeAny | undefined = undefined, P extends ZodTypeAny | undefined = undefined>(path: string, spec: RouteSpec<A, B, Q, P>, h: (ctx: Ctx<A, B, Q, P>) => unknown) => this.add('patch', path, spec, h);
  delete = <const A extends AuthMode, B extends ZodTypeAny | undefined = undefined, Q extends ZodTypeAny | undefined = undefined, P extends ZodTypeAny | undefined = undefined>(path: string, spec: RouteSpec<A, B, Q, P>, h: (ctx: Ctx<A, B, Q, P>) => unknown) => this.add('delete', path, spec, h);
}

export function buildOpenApi(serverUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  const schema = (s: ZodTypeAny) => {
    const json = zodToJsonSchema(s, { target: 'openApi3', $refStrategy: 'none' }) as Record<string, unknown>;
    delete json.$schema;
    return json;
  };
  for (const d of apiDocs) {
    const openPath = d.path.replace(/:(\w+)/g, '{$1}');
    const parameters: unknown[] = [];
    for (const [location, s] of [['path', d.params], ['query', d.query]] as const) {
      if (!s) continue;
      const props = (schema(s).properties ?? {}) as Record<string, unknown>;
      const required = new Set((schema(s).required as string[] | undefined) ?? []);
      for (const [name, prop] of Object.entries(props)) parameters.push({ name, in: location, required: location === 'path' || required.has(name), schema: prop });
    }
    for (const match of openPath.matchAll(/\{(\w+)\}/g)) {
      if (!parameters.some((p) => (p as { name: string }).name === match[1])) parameters.push({ name: match[1], in: 'path', required: true, schema: { type: 'string' } });
    }
    const roles = Array.isArray(d.auth) ? ` Roles: ${(d.auth as Role[]).join(', ')}.` : '';
    const perm = d.permission ? ` Permission: ${d.permission}.` : '';
    paths[openPath] ??= {};
    paths[openPath][d.method] = {
      tags: [d.tag],
      summary: d.summary,
      description: `${d.description ?? ''}${d.auth === 'public' ? ' Public.' : d.auth === 'optional' ? ' Authentication optional.' : ' Requires authentication.'}${roles}${perm}`.trim(),
      ...(d.auth === 'public' ? {} : { security: [{ bearerAuth: [] }] }),
      parameters,
      ...(d.body ? { requestBody: { required: true, content: { 'application/json': { schema: schema(d.body) } } } } : {}),
      responses: {
        [String(d.status)]: { description: 'Success. JSON responses use `{ "data": ... }`; paginated lists add `meta`.' },
        default: { description: 'Error: `{ "error": { "code", "message", "details?" }, "requestId" }`' },
      },
    };
  }
  return {
    openapi: '3.0.3',
    info: { title: 'PERFECT KSTUPPL API', version: '1.0.0', description: 'REST API for the PERFECT KSTUPPL learning platform.' },
    servers: [{ url: `${serverUrl}/api/v1` }],
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
    paths,
  };
}
