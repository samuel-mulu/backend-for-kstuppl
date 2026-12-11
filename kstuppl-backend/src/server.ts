import { createApp } from './app.js';
import { db } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { reconcilePending } from './modules/commerce/commerce.service.js';

const server = createApp().listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV, storage: env.STORAGE_DRIVER, email: env.EMAIL_TRANSPORT, payments: env.paymentsConfigured ? 'configured' : 'not configured' }, 'PERFECT KSTUPPL API listening');
});
server.requestTimeout = 60_000;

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

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down');
  server.close(() => {
    void db.$disconnect().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled rejection'));
