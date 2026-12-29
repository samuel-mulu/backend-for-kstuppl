import { db } from '../../config/db.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { Page, paging } from '../../common/http.js';
import { sendEmail, templates } from '../../integrations/email.js';
import { publish } from '../realtime/bus.js';

export interface NotificationInput {
  type: string;
  title: string;
  body?: string;
  /** Path inside the web application, e.g. /learn/course-slug. */
  link?: string;
  /** Also deliver by email (only for messages the learner must not miss). */
  email?: boolean;
}

/** Creates an in-app notification. Delivery failures never break the business operation that triggered it. */
export async function notify(userId: string, input: NotificationInput) {
  try {
    await db.notification.create({ data: { userId, type: input.type, title: input.title, body: input.body ?? '', link: input.link } });
    publish({ topic: 'notifications', userId });
    if (input.email) {
      const user = await db.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
      // Not awaited: the request that triggered the notification should not wait on the mail server.
      if (user?.email) {
        void sendEmail({ to: user.email, ...templates.notification(user.name, input.title, input.body ?? '', input.link ? `${env.APP_ORIGIN}${input.link}` : undefined) }).catch((err: unknown) =>
          logger.error({ err, userId, type: input.type }, 'Notification email failed'),
        );
      }
    }
  } catch (err) {
    logger.error({ err, userId, type: input.type }, 'Notification failed');
  }
}

export async function notifyMany(userIds: string[], input: Omit<NotificationInput, 'email'>) {
  if (!userIds.length) return;
  try {
    for (let i = 0; i < userIds.length; i += 1000) {
      await db.notification.createMany({ data: userIds.slice(i, i + 1000).map((userId) => ({ userId, type: input.type, title: input.title, body: input.body ?? '', link: input.link })) });
    }
    publish(...userIds.map((userId) => ({ topic: 'notifications' as const, userId })));
  } catch (err) {
    logger.error({ err, type: input.type }, 'Bulk notification failed');
  }
}

export async function listNotifications(userId: string, q: { page: number; limit: number; unread?: boolean }) {
  const where = { userId, ...(q.unread ? { readAt: null } : {}) };
  const [items, total] = await Promise.all([db.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...paging(q) }), db.notification.count({ where })]);
  return new Page(items, total, q.page, q.limit);
}

export const unreadCount = (userId: string) => db.notification.count({ where: { userId, readAt: null } });

export async function markRead(userId: string, ids?: string[]) {
  await db.notification.updateMany({ where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
}
