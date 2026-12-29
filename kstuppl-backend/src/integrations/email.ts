import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Messages captured by the `memory` transport (automated tests only). */
export const memoryOutbox: EmailMessage[] = [];

let transporter: Transporter | undefined;
function smtp() {
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    // A blocked port (Render's free plan blocks 465 and 587) must fail in seconds, not hang a request.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transporter;
}

export const emailEnabled = () => env.EMAIL_TRANSPORT !== 'disabled';
/** Why the last SMTP delivery failed, shown by the administrator's test email. */
export let lastEmailError: string | null = null;

/**
 * Sends a transactional email. The `log` transport (development only, refused in production by env
 * validation) writes the message to the server log instead of delivering it. Failures are logged and
 * reported to the caller as `false`; they never pretend delivery succeeded.
 */
export async function sendEmail(message: EmailMessage): Promise<boolean> {
  switch (env.EMAIL_TRANSPORT) {
    case 'disabled':
      logger.warn({ to: message.to, subject: message.subject }, 'Email not sent: EMAIL_TRANSPORT=disabled');
      return false;
    case 'memory':
      memoryOutbox.push(message);
      return true;
    case 'log':
      logger.info({ to: message.to, subject: message.subject, text: message.text }, 'DEVELOPMENT EMAIL (not delivered)');
      return true;
    case 'smtp':
      try {
        await smtp().sendMail({ from: env.EMAIL_FROM, to: message.to, subject: message.subject, text: message.text });
        return true;
      } catch (err) {
        lastEmailError = err instanceof Error ? err.message.slice(0, 300) : 'Unknown error';
        logger.error({ err, subject: message.subject }, 'Email delivery failed');
        return false;
      }
  }
}

const footer = '\n\n—\nPERFECT KSTUPPL · Knowledge without boundaries\nAn education initiative by PERFECT HUB';

export const templates = {
  verifyEmail: (name: string, url: string) => ({
    subject: 'Confirm your email address',
    text: `Hello ${name},\n\nPlease confirm your email address to secure your account and enable purchases:\n${url}\n\nThis link expires in 48 hours. If you did not create an account, you can ignore this message.${footer}`,
  }),
  resetPassword: (name: string, url: string) => ({
    subject: 'Reset your password',
    text: `Hello ${name},\n\nWe received a request to reset your password. Use this link within 1 hour:\n${url}\n\nIf you did not request this, you can ignore this message; your password will not change.${footer}`,
  }),
  invite: (name: string, role: string, url: string) => ({
    subject: 'Your PERFECT KSTUPPL account',
    text: `Hello ${name},\n\nAn account with the ${role.toLowerCase().replace('_', ' ')} role was created for you. Set your password within 7 days:\n${url}${footer}`,
  }),
  notification: (name: string, title: string, body: string, url?: string) => ({
    subject: title,
    text: `Hello ${name},\n\n${body}${url ? `\n\n${url}` : ''}${footer}`,
  }),
};
