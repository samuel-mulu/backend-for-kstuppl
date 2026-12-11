import { createRequire } from 'node:module';
import pino from 'pino';
import { env } from './env.js';

/** Paths removed from every log line so secrets and credentials never reach log storage. */
export const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-chapa-signature"]',
  'req.headers["chapa-signature"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.refreshToken',
  '*.accessToken',
  '*.token',
];

/** Readable logs in development, when the dev-only pino-pretty package is installed; JSON lines otherwise. */
function prettyAvailable() {
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

export const logger = pino({
  level: env.isTest ? 'silent' : env.LOG_LEVEL,
  redact: { paths: redactPaths, censor: '[redacted]' },
  base: { service: 'kstuppl-api' },
  timestamp: pino.stdTimeFunctions.isoTime,
  ...(env.NODE_ENV === 'development' && prettyAvailable() ? { transport: { target: 'pino-pretty', options: { colorize: true, singleLine: true } } } : {}),
});
