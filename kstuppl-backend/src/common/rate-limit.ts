import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const json = (message: string) => ({ error: { code: 'RATE_LIMITED', message } });
const make = (windowMs: number, limit: number, message: string, skipGatewayServer = false) =>
  rateLimit({
    windowMs,
    limit: env.isTest ? 10_000 : limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: json(message),
    // Cached server-side page renders from the web gateway have no visitor IP; they must not share one bucket.
    skip: skipGatewayServer ? (_req, res) => res.locals.gatewayServer === true : undefined,
  });

/** Sign-in, registration and password recovery. */
export const authLimiter = make(15 * 60_000, 30, 'Too many attempts. Please wait a few minutes and try again.');
/** Requests that send an SMS code, per client (each number has its own limits too). */
export const codeLimiter = make(60 * 60_000, 10, 'Too many codes were requested. Please try again later.');
/** Public forms such as contact and certificate verification. */
export const formLimiter = make(60 * 60_000, 20, 'Too many submissions. Please try again later.');
/** General API ceiling per client. */
export const apiLimiter = make(60_000, env.API_RATE_LIMIT, 'Too many requests. Please slow down.', true);
