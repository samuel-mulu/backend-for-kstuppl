/**
 * Re-verifies payments that stayed pending (for example when a learner closed the browser before
 * returning from checkout). Schedule every 15 minutes, e.g. with cron or a systemd timer:
 *   docker compose exec -T api node dist/jobs/reconcile-payments.js   (production image)
 *   npm run payments:reconcile                                            (development)
 */
import { db } from '../config/db.js';
import { logger } from '../config/logger.js';
import { reconcilePending } from '../modules/commerce/commerce.service.js';

reconcilePending(10)
  .then((result) => logger.info(result, 'Payment reconciliation finished'))
  .catch((err: unknown) => {
    logger.error({ err }, 'Payment reconciliation failed');
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
