import { createApp } from './app.js';
import { db } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { keyMode } from './integrations/chapa.js';
import { reconcilePending } from './modules/commerce/commerce.service.js';
import { attachRealtime } from './modules/realtime/realtime.service.js';
import { runReminders } from './modules/sms/reminders.js';
import { drainSms } from './modules/sms/sms.service.js';

const server = createApp().listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV, storage: env.STORAGE_DRIVER, email: env.EMAIL_TRANSPORT, sms: env.SMS_TRANSPORT, payments: env.paymentsConfigured ? `${keyMode(env.CHAPA_SECRET_KEY)} key, ${env.CHAPA_BASE_URL}` : 'not configured' }, 'PERFECT KSTUPPL API listening');
});
server.requestTimeout = 60_000;
const live = attachRealtime(server);

// Re-verify payments left pending (a learner closed the tab before returning from checkout). Runs in
// the API process so hosts without a scheduler need nothing extra; verification is idempotent, so
// several instances or the standalone job running too is harmless.
if (env.paymentsConfigured && env.PAYMENT_RECONCILE_MINUTES > 0 && !env.isTest) {
  setInterval(() => {
    reconcilePending(10)
      .then((r) => r.checked && logger.info(r, 'Payment reconciliation finished'))
      .catch((err: unknown) => logger.error({ err }, 'Payment reconciliation failed'));
  }, env.PAYMENT_RECONCILE_MINUTES * 60_000).unref();
}

// Text messages left waiting by a restart are delivered now; reminders are checked every hour and each
// is sent once, so several instances or the standalone job running too is harmless.
if (env.SMS_TRANSPORT !== 'disabled' && !env.isTest) {
  const remind = () => void runReminders().catch((err: unknown) => logger.error({ err }, 'SMS reminders failed'));
  void drainSms().catch((err: unknown) => logger.error({ err }, 'SMS queue failed'));
  setTimeout(remind, 60_000).unref();
  setInterval(remind, 3600_000).unref();
}

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down');
  // Open live connections would otherwise keep the server from closing. This also closes the HTTP server.
  void live.close().finally(() => {
    void db.$disconnect().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled rejection'));
