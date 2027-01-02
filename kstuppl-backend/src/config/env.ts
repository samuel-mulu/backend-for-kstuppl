import 'dotenv/config';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: z.string().url(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /** Public URL of the web application. Used in emails, payment return URLs and certificate QR codes. */
    APP_ORIGIN: z.string().url().default('http://localhost:3000'),
    /** Public URL of this API (reachable by payment providers for callbacks). */
    API_PUBLIC_URL: z
      .string()
      .url()
      .default(process.env.RENDER_EXTERNAL_URL ?? 'http://localhost:4000'), // Render provides its public URL
    TRUST_PROXY: z.string().default('loopback'),
    /**
     * Shared with the web application. Requests carrying it come from the web gateway, which
     * reports the visitor's real IP; without it every visitor would share the gateway's IP for
     * rate limiting. Unset: client IPs come from TRUST_PROXY only.
     */
    GATEWAY_SECRET: optional,
    /** Re-verify pending payments in the API process every N minutes (0 = off; use the job instead). */
    PAYMENT_RECONCILE_MINUTES: z.coerce.number().int().min(0).max(1440).default(15),
    JWT_ACCESS_SECRET: optional,
    JWT_SECRET: optional,
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    EMAIL_TRANSPORT: z.enum(['smtp', 'log', 'memory', 'disabled']).default('log'),
    SMTP_HOST: optional,
    SMTP_PORT: z.coerce.number().int().default(587),
    SMTP_SECURE: bool,
    SMTP_USER: optional,
    SMTP_PASSWORD: optional,
    EMAIL_FROM: z.string().default('PERFECT KSTUPPL <no-reply@localhost>'),
    /** Text messages. `log` prints them (development only); `geez` delivers through Geez SMS. */
    SMS_TRANSPORT: z.preprocess((v) => v || undefined, z.enum(['geez', 'log', 'memory', 'disabled']).default('disabled')), // left empty on the server = off
    GEEZSMS_TOKEN: optional,
    GEEZSMS_SHORTCODE_ID: optional,
    GEEZSMS_URL: z.string().url().default('https://api.geezsms.com/api/v1/sms/send'),
    STORAGE_DRIVER: z.enum(['r2', 'local', 'disabled']).default('local'),
    LOCAL_STORAGE_DIR: z.string().default('./storage'),
    /** Path prefix browsers use to reach this API through the web application's proxy. */
    PUBLIC_API_BASE: z.string().default('/api/backend'),
    R2_ACCOUNT_ID: optional,
    R2_ACCESS_KEY_ID: optional,
    R2_SECRET_ACCESS_KEY: optional,
    R2_BUCKET: optional,
    MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(200).default(25),
    /** API requests per minute from one internet address. Raise it when many people share one (branch Wi-Fi, mobile networks). */
    API_RATE_LIMIT: z.coerce.number().int().min(60).max(100_000).default(600),
    /** Largest book or document in the digital library. */
    LIBRARY_MAX_MB: z.coerce.number().int().min(1).max(200).default(50),
    YOUTUBE_API_KEY: optional,
    CHAPA_SECRET_KEY: optional,
    CHAPA_WEBHOOK_SECRET: optional,
    CHAPA_BASE_URL: z.string().url().default('https://api.chapa.global/v2'),
  })
  .superRefine((env, ctx) => {
    const secret = env.JWT_ACCESS_SECRET ?? env.JWT_SECRET;
    if (!secret || secret.length < 32 || secret.startsWith('replace-')) {
      ctx.addIssue({ code: 'custom', path: ['JWT_ACCESS_SECRET'], message: 'Set a random secret of at least 32 characters' });
    }
    if (env.NODE_ENV === 'production') {
      if (env.EMAIL_TRANSPORT === 'log' || env.EMAIL_TRANSPORT === 'memory')
        ctx.addIssue({ code: 'custom', path: ['EMAIL_TRANSPORT'], message: 'Use smtp or disabled in production' });
      if (env.SMS_TRANSPORT === 'log' || env.SMS_TRANSPORT === 'memory')
        ctx.addIssue({ code: 'custom', path: ['SMS_TRANSPORT'], message: 'Use geez or disabled in production' });
      if (env.STORAGE_DRIVER === 'local')
        ctx.addIssue({ code: 'custom', path: ['STORAGE_DRIVER'], message: 'Use r2 or disabled in production' });
      if (!env.APP_ORIGIN.startsWith('https://'))
        ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'Production APP_ORIGIN must use HTTPS' });
    }
    if (env.GATEWAY_SECRET && env.GATEWAY_SECRET.length < 32)
      ctx.addIssue({ code: 'custom', path: ['GATEWAY_SECRET'], message: 'Use at least 32 random characters' });
    if (env.EMAIL_TRANSPORT === 'smtp' && !env.SMTP_HOST)
      ctx.addIssue({ code: 'custom', path: ['SMTP_HOST'], message: 'SMTP_HOST is required for smtp transport' });
    if (env.SMS_TRANSPORT === 'geez' && !env.GEEZSMS_TOKEN)
      ctx.addIssue({ code: 'custom', path: ['GEEZSMS_TOKEN'], message: 'GEEZSMS_TOKEN is required for geez transport' });
    if (env.STORAGE_DRIVER === 'r2') {
      for (const key of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'] as const)
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required for r2 storage` });
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`Invalid environment configuration:\n${details}`);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  accessSecret: (parsed.data.JWT_ACCESS_SECRET ?? parsed.data.JWT_SECRET) as string,
  isProduction: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
  paymentsConfigured: Boolean(parsed.data.CHAPA_SECRET_KEY),
};
export type Env = typeof env;
