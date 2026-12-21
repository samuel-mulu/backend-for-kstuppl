/**
 * Sends payment reminders that are due today. The API also runs this every hour; schedule it once a
 * day in office hours when the API sleeps on your hosting plan:
 *   node dist/jobs/sms-reminders.js   (production image)
 *   npm run sms:reminders             (development)
 * Nothing is sent until "automatic reminders" is switched on in Settings.
 */
import { db } from '../config/db.js';
import { logger } from '../config/logger.js';
import { runReminders } from '../modules/sms/reminders.js';

runReminders()
  .then((result) => logger.info(result, 'SMS reminders finished'))
  .catch((err: unknown) => {
    logger.error({ err }, 'SMS reminders failed');
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
