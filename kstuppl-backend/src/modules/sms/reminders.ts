import { db } from '../../config/db.js';
import { logger } from '../../config/logger.js';
import { addDays, daysBetween, officeHour, toDate, toIso, today } from '../../common/dates.js';
import { smsEnabled } from '../../integrations/sms.js';
import { DUE_SOON_DAYS, amountDue } from '../students/billing.js';
import { getSetting } from '../settings/settings.service.js';
import { autoSms, birr, closeInterrupted, drainSms } from './sms.service.js';

/** Overdue students are reminded once a week, at most this many times for one due date. */
export const MAX_OVERDUE_REMINDERS = 3;

/**
 * Which reminder a due date needs today. Each stage is sent once (see dedupeKey), however often the
 * job runs. A payment that has been late for longer than the last stage gets none, so switching
 * reminders on does not message everyone who ever owed money.
 */
export function reminderStage(dueOn: string, now: string): { kind: 'DUE_SOON' | 'OVERDUE'; stage: string } | null {
  const late = daysBetween(dueOn, now);
  if (late <= 0) return -late <= DUE_SOON_DAYS ? { kind: 'DUE_SOON', stage: 'soon' } : null;
  const week = Math.ceil(late / 7);
  return week <= MAX_OVERDUE_REMINDERS ? { kind: 'OVERDUE', stage: `late${week}` } : null;
}

export async function runReminders({ force = false, now = today() } = {}) {
  await closeInterrupted();
  const hour = officeHour();
  const skip = !smsEnabled() ? 'SMS is not configured' : !(await getSetting('sms.autoReminders')) ? 'Automatic reminders are switched off' : !force && (hour < 8 || hour >= 18) ? 'Outside office hours' : null;
  if (skip) return { checked: 0, queued: 0, skipped: skip };
  let checked = 0;
  let queued = 0;
  let cursor: string | undefined;
  for (;;) {
    const rows = await db.programRegistration.findMany({
      where: { status: { in: ['ACTIVE', 'COMPLETED'] }, nextDueOn: { gte: toDate(addDays(now, -7 * MAX_OVERDUE_REMINDERS)), lte: toDate(addDays(now, DUE_SOON_DAYS)) } },
      include: { program: { select: { name: true } }, breaks: true },
      orderBy: { id: 'asc' },
      take: 200,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const r of rows) {
      checked++;
      const dueOn = toIso(r.nextDueOn!);
      const reminder = reminderStage(dueOn, now);
      if (!reminder) continue;
      const sent = await autoSms(reminder.kind, r.studentId, `due:${r.id}:${dueOn}:${reminder.stage}`, { program: r.program.name, dueDate: dueOn, amount: birr(amountDue(r, now)), balance: birr(r.balanceMinor ?? 0) });
      if (sent) queued++;
    }
    if (rows.length < 200) break;
    cursor = rows.at(-1)!.id;
  }
  await drainSms();
  if (queued) logger.info({ checked, queued }, 'SMS reminders queued');
  return { checked, queued, skipped: null };
}
