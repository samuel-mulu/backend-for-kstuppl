import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { logger } from '../config/logger.js';

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'AUTHENTICATION_REQUIRED'
  | 'INVALID_CREDENTIALS'
  | 'SESSION_EXPIRED'
  | 'FORBIDDEN'
  | 'RESOURCE_NOT_FOUND'
  | 'CONFLICT'
  | 'INVALID_STATE'
  | 'PAYMENT_REQUIRED'
  | 'RATE_LIMITED'
  | 'PAYLOAD_TOO_LARGE'
  | 'INTEGRATION_UNAVAILABLE'
  | 'INTEGRATION_FAILED'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, 'VALIDATION_FAILED', message, details);
export const unauthorized = (message = 'Authentication required') => new AppError(401, 'AUTHENTICATION_REQUIRED', message);
export const forbidden = (message = 'You do not have permission to perform this action') => new AppError(403, 'FORBIDDEN', message);
export const notFound = (resource = 'Resource') => new AppError(404, 'RESOURCE_NOT_FOUND', `${resource} not found`);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);
export const invalidState = (message: string) => new AppError(409, 'INVALID_STATE', message);
export const unavailable = (message: string) => new AppError(503, 'INTEGRATION_UNAVAILABLE', message);

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: { code: 'RESOURCE_NOT_FOUND', message: 'Route not found' }, requestId: req.id });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const requestId = String(req.id ?? '');
  const send = (status: number, code: ErrorCode, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, ...(details === undefined ? {} : { details }) }, requestId });

  if (err instanceof AppError) return send(err.status, err.code, err.message, err.details);
  if (err instanceof ZodError) {
    return send(400, 'VALIDATION_FAILED', 'Some fields are invalid', err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return send(409, 'CONFLICT', 'A record with these details already exists');
    if (err.code === 'P2003') return send(409, 'CONFLICT', 'This record is linked to other records');
    if (err.code === 'P2025') return send(404, 'RESOURCE_NOT_FOUND', 'Resource not found');
  }
  if (typeof err === 'object' && err && 'type' in err && (err as { type: string }).type === 'entity.too.large') {
    return send(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  }
  if (typeof err === 'object' && err && 'type' in err && (err as { type: string }).type === 'entity.parse.failed') {
    return send(400, 'VALIDATION_FAILED', 'Request body is not valid JSON');
  }
  logger.error({ err, requestId }, 'Unhandled error');
  return send(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
}
