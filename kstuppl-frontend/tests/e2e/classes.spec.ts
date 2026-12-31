import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { OWNER, textsTo, waitForCode } from './env';

/**
 * Classes and the weekly timetable through the real UI: the office adds a room and a class, adds a
 * student and sets the weekly times; the teacher sees the week and cancels a meeting; the student's
 * open timetable shows the cancellation by itself.
 */
const stamp = Date.now().toString(36);
const PROGRAM = `Graphic Design ${stamp}`;
const CLASS = `Design morning ${stamp}`;
const ROOM = `Studio ${stamp}`;
const TEACHER = { name: `Teacher ${stamp}`, email: `teacher.${stamp}@example.test`, password: 'Teacher-Pass-2026' };
const STUDENT = { name: `Hiwet Class ${stamp}`, phone: '0944 556 677', password: 'Student-Pass-2026' };

/** Set-up the UI already covers elsewhere goes straight to the API, as the signed-in administrator. */
async function call<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  const result = await page.evaluate(
    async ([m, p, b]) => {
      const res = await fetch(`/api/backend/${p}`, { method: m as string, headers: b ? { 'Content-Type': 'application/json' } : undefined, body: b ? JSON.stringify(b) : undefined });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    [method, path, body] as const,
  );
  if (result.status >= 300) throw new Error(`${method} ${path}: ${result.status} ${JSON.stringify(result.body)}`);
  return result.body?.data as T;
}

const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** 1 = Monday … 7 = Sunday, of a YYYY-MM-DD date. */
const weekdayOf = (iso: string) => ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

test.describe.serial('classes and timetable', () => {
  let contexts: BrowserContext[] = [];
  let admin: Page;
  let teacher: Page;
  let student: Page;
  // The class meets later today's weekday, so the meeting is in this week and still in the future.
  const day = weekdayOf(todayIso());

  test.beforeAll(async ({ browser }) => {
    contexts = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
    [admin, teacher, student] = await Promise.all(contexts.map((c) => c.newPage()));
  });
  test.afterAll(async () => {
    await Promise.all(contexts.map((c) => c.close()));
  });

  test('set-up: a program, a registered student with an account and a teacher', async () => {
    await admin.goto('/login');
    await admin.getByLabel('Phone number or email').fill(OWNER.email);
    await admin.getByLabel('Password', { exact: true }).fill(OWNER.password);
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await expect(admin).toHaveURL(/\/admin$/);

    const options = await call<{ branches: { id: string; name: string }[] }>(admin, 'GET', 'admin/office/options');
    const shire = options.branches.find((b) => b.name === 'Shire')!.id;
    const program = await call<{ id: string }>(admin, 'POST', 'admin/programs', { name: PROGRAM, registrationFeeMinor: 0, feeMinor: 600_000, monthlyFeeMinor: 200_000, durationMonths: 3, selfRegistration: false });
    await call(admin, 'POST', 'admin/students', { fullName: STUDENT.name, phone: STUDENT.phone.replace(/\s/g, ''), branchId: shire, program: { programId: program.id, plan: 'MONTHLY' } });
    const invite = await call<{ inviteUrl: string }>(admin, 'POST', 'admin/invitations', { name: TEACHER.name, email: TEACHER.email, role: 'INSTRUCTOR' });

    const url = new URL(invite.inviteUrl);
    await teacher.goto(url.pathname + url.search);
    await teacher.getByLabel('New password', { exact: true }).fill(TEACHER.password);
    await teacher.getByLabel('Repeat the password', { exact: true }).fill(TEACHER.password);
    await teacher.getByRole('button', { name: 'Activate account' }).click();
    await expect(teacher).toHaveURL(/\/instructor/);

    // Signing up with the phone and name of the office record links the two.
    await student.goto('/register');
    await student.getByLabel('Full name').fill(STUDENT.name);
    await student.getByLabel('Phone number').fill(STUDENT.phone);
    await student.getByLabel('Nearest branch').selectOption({ label: 'Shire' });
    await student.getByLabel('Password', { exact: true }).fill(STUDENT.password);
    await student.getByLabel('I am 18 years of age or older').check();
    await student.getByLabel(/I accept the/).check();
    const seen = (await textsTo(STUDENT.phone)).length;
    await student.getByRole('button', { name: 'Send code' }).click();
    await student.getByLabel('Code from the SMS').fill(await waitForCode(STUDENT.phone, seen));
    await student.getByRole('button', { name: 'Create account' }).click();
    await expect(student).not.toHaveURL(/\/register/);
  });

  test('the office adds a room and a class, its student and its weekly time', async () => {
    await admin.goto('/admin/classes');
    await admin.getByRole('tab', { name: 'Rooms' }).click();
    await admin.getByRole('button', { name: 'New room' }).click();
    let dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Branch').selectOption({ label: 'Shire' });
    await dialog.getByLabel('Name').fill(ROOM);
    await dialog.getByLabel('Seats').fill('24');
    await dialog.getByRole('button', { name: 'Add room' }).click();
    await expect(admin.getByRole('row', { name: new RegExp(ROOM) })).toContainText('24');

    await admin.getByRole('button', { name: 'New class' }).first().click();
    dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Name').fill(CLASS);
    await dialog.getByLabel('Program').selectOption({ label: PROGRAM });
    await dialog.getByLabel('Branch').selectOption({ label: 'Shire' });
    await dialog.getByLabel('Teacher').selectOption({ label: TEACHER.name });
    await dialog.getByLabel('Usual room').selectOption({ label: `${ROOM} (24 seats)` });
    await dialog.getByRole('button', { name: 'Create class' }).click();
    await expect(admin).toHaveURL(/\/admin\/classes\/[0-9a-f-]+$/);
    await expect(admin.getByRole('heading', { name: CLASS })).toBeVisible();

    await admin.getByRole('tab', { name: /Students/ }).click();
    await admin.getByRole('button', { name: 'Add students' }).click();
    dialog = admin.getByRole('dialog', { name: 'Add students' });
    await dialog.getByRole('checkbox', { name: `Choose ${STUDENT.name}` }).check();
    await dialog.getByRole('button', { name: 'Add 1 student' }).click();
    await expect(admin.getByRole('row', { name: new RegExp(STUDENT.name) })).toContainText('Signs in');

    await admin.getByRole('tab', { name: 'Weekly timetable' }).click();
    await admin.getByRole('button', { name: 'Add a time' }).click();
    const line = admin.getByRole('group', { name: 'Time 1' });
    await line.getByLabel('Day').selectOption(String(day));
    await line.getByLabel('Starts').fill('23:00');
    await line.getByLabel('Ends').fill('23:45');
    await line.getByLabel('Subject').fill('Colour theory');
    await admin.getByRole('button', { name: 'Save timetable' }).click();
    await expect(admin.getByText('Timetable saved')).toBeVisible();

    await admin.goto('/admin/timetable');
    await expect(admin.getByRole('button', { name: new RegExp(CLASS) }).filter({ visible: true }).first()).toBeVisible();
  });

  test('the teacher cancels the meeting and the student’s timetable follows by itself', async () => {
    await student.goto('/learning/programs');
    const timetable = student.getByRole('region', { name: 'My timetable' });
    await expect(timetable.getByText('Colour theory').filter({ visible: true }).first()).toBeVisible();
    await expect(timetable.getByText(`Teacher: ${TEACHER.name}`)).toBeVisible();

    await teacher.goto('/instructor/classes');
    await expect(teacher.getByRole('link', { name: new RegExp(CLASS) }).first()).toBeVisible();
    await teacher.getByRole('button', { name: new RegExp(`23:00–23:45.*${CLASS}`) }).filter({ visible: true }).first().click();
    const dialog = teacher.getByRole('dialog', { name: CLASS });
    await expect(dialog).toContainText(ROOM);
    await dialog.getByRole('button', { name: 'Cancel this class' }).click();
    await expect(teacher.getByText('Class cancelled.')).toBeVisible();

    await expect(timetable.getByText('Cancelled').filter({ visible: true }).first()).toBeVisible({ timeout: 10_000 });
    await student.goto('/notifications');
    await expect(student.getByText(`Class cancelled: ${CLASS}`)).toBeVisible();
  });

  test('the teacher brings the class back and marks attendance; the student and the office see it', async () => {
    await teacher.getByRole('button', { name: new RegExp(`23:00–23:45.*${CLASS}`) }).filter({ visible: true }).first().click();
    await teacher.getByRole('dialog', { name: CLASS }).getByRole('button', { name: 'Bring the class back' }).click();
    await expect(teacher.getByText('Class is back on')).toBeVisible();

    const today = teacher.getByRole('region', { name: 'Today' });
    await today.getByRole('button', { name: 'Take attendance' }).click();
    const list = teacher.getByRole('dialog', { name: `Attendance: ${CLASS}` });
    await expect(list.getByText('1 present')).toBeVisible();
    await list.getByRole('radiogroup', { name: `${STUDENT.name}: attendance` }).getByText('Late').click();
    await list.getByLabel(`Note for ${STUDENT.name}`).fill('Bus was late');
    await list.getByRole('button', { name: 'Save attendance' }).click();
    await expect(teacher.getByText('Attendance saved')).toBeVisible();
    await expect(today.getByRole('button', { name: 'Attendance', exact: true })).toBeVisible();

    await student.goto('/learning/attendance');
    const mine = student.getByRole('region', { name: 'My attendance' });
    await expect(mine.getByText('100%')).toBeVisible();
    await expect(mine.getByText('Late').first()).toBeVisible();
    await expect(mine.getByText('Bus was late')).toBeVisible();

    await admin.goto('/admin/attendance');
    await expect(admin.getByRole('row', { name: new RegExp(STUDENT.name) })).toContainText('100%');
  });

  test('the teacher checks in, takes a break and checks out; the office follows on the staff board', async () => {
    await admin.goto('/admin/staff-attendance');
    const row = admin.getByRole('row', { name: new RegExp(TEACHER.name) });
    await teacher.goto('/instructor/time-clock');
    const clock = teacher.getByRole('region', { name: 'Time clock' });
    await expect(clock.getByText('You have not checked in today')).toBeVisible();

    await clock.getByRole('button', { name: 'Check in' }).click();
    await expect(clock.getByText(/^Checked in since \d\d:\d\d/)).toBeVisible();
    await expect(row).toContainText('In');

    await clock.getByRole('button', { name: 'Start break' }).click();
    await expect(clock.getByText(/^On a break since/)).toBeVisible();
    await expect(row).toContainText('On break');
    await clock.getByRole('button', { name: 'End break' }).click();
    await clock.getByRole('button', { name: 'Check out' }).click();
    await teacher.getByRole('dialog', { name: 'Check out now?' }).getByRole('button', { name: 'Check out' }).click();
    await expect(clock.getByText(/^Checked out at/)).toBeVisible();
    await expect(clock.getByRole('list', { name: 'Today’s times' }).getByRole('listitem')).toHaveCount(4);
    await expect(row).toContainText('Out');

    // The office removes the check-out, with a reason; the teacher is told.
    await row.getByRole('button', { name: `Open ${TEACHER.name}’s times` }).click();
    const day = admin.getByRole('dialog', { name: new RegExp(TEACHER.name) });
    await expect(day.getByText('From their own device').first()).toBeVisible();
    await day.getByRole('button', { name: /^Remove checked out at/ }).click();
    await day.getByLabel('Reason').fill('Was still teaching');
    await day.getByRole('button', { name: 'Remove time' }).click();
    await expect(admin.getByText('Time removed')).toBeVisible();
    await expect(day.getByText('Removed by')).toBeVisible();
    await expect(clock.getByText(/^Checked in since/)).toBeVisible();
    await teacher.goto('/notifications');
    await expect(teacher.getByText(/Your working time on .* was corrected/)).toBeVisible();
  });

  test('the teacher and the student chat live in the class chat, with a photo', async () => {
    await student.goto('/learning/chat');
    await expect(student.getByRole('button', { name: CLASS, exact: true })).toBeVisible();
    await teacher.goto('/instructor/chat');
    await teacher.getByRole('button', { name: CLASS, exact: true }).click();
    const teacherChat = teacher.getByRole('region', { name: CLASS });
    await teacherChat.getByLabel('Write a message').fill('Welcome to the class chat');
    await teacherChat.getByLabel('Write a message').press('Enter');
    await expect(teacherChat.getByText('Welcome to the class chat')).toBeVisible();

    // The student's open page shows the new message as unread without reloading.
    await student.getByRole('button', { name: `${CLASS}, 1 unread` }).click();
    const studentChat = student.getByRole('region', { name: CLASS });
    await expect(studentChat.getByText('Welcome to the class chat')).toBeVisible();
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c50000000049454e44ae426082', 'hex');
    await studentChat.locator('input[type=file]').setInputFiles({ name: 'homework.png', mimeType: 'image/png', buffer: png });
    await studentChat.getByLabel('Write a message').fill('Here is my homework');
    await studentChat.getByRole('button', { name: 'Send' }).click();
    await expect(studentChat.getByRole('img', { name: 'homework.png' })).toBeVisible();

    await expect(teacherChat.getByText('Here is my homework')).toBeVisible();
    await expect(teacherChat.getByRole('img', { name: 'homework.png' })).toBeVisible();
    await teacherChat.getByRole('listitem').filter({ hasText: 'Here is my homework' }).getByRole('button', { name: 'Remove message' }).click();
    await teacher.getByRole('dialog', { name: 'Remove this message?' }).getByRole('button', { name: 'Remove message' }).click();
    await expect(studentChat.getByText('Message removed')).toBeVisible();
    await expect(studentChat.getByRole('img', { name: 'homework.png' })).toHaveCount(0);
  });

  test('the teacher adds class notes to the library; the student opens them but not staff items', async () => {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
    await teacher.goto('/instructor/classes');
    await teacher.getByRole('link', { name: new RegExp(CLASS) }).first().click();
    await teacher.getByRole('tab', { name: 'Materials' }).click();
    await expect(teacher.getByText('No materials for this class yet')).toBeVisible();
    await teacher.getByRole('button', { name: 'Add to library' }).click();
    const form = teacher.getByRole('dialog', { name: 'Add to library' });
    await form.locator('input[type=file]').setInputFiles({ name: 'colour-theory-notes.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(form.getByText('colour-theory-notes.pdf')).toBeVisible();
    await expect(form.getByLabel('Title')).toHaveValue('colour theory notes');
    await form.getByLabel('Title').fill('Colour theory notes');
    await form.getByLabel('Author', { exact: false }).fill(TEACHER.name);
    await form.getByRole('button', { name: 'Add to library' }).click();
    await expect(teacher.getByRole('article', { name: 'Colour theory notes' })).toBeVisible();

    await admin.goto('/admin/library');
    await admin.getByRole('button', { name: 'Add to library' }).click();
    const staffForm = admin.getByRole('dialog', { name: 'Add to library' });
    await staffForm.getByRole('tab', { name: 'A web link' }).click();
    await staffForm.getByLabel('Web link').fill('https://example.org/staff-handbook');
    await staffForm.getByLabel('Title').fill(`Staff handbook ${stamp}`);
    await staffForm.getByLabel('Who can open it').selectOption({ label: 'Staff and teachers only' });
    await staffForm.getByRole('button', { name: 'Add to library' }).click();
    await expect(admin.getByRole('article', { name: `Staff handbook ${stamp}` })).toBeVisible();
    // The office sees the class notes too, with how often they were opened.
    await expect(admin.getByRole('article', { name: 'Colour theory notes' })).toContainText('Opened 0 times');

    await student.goto('/learning/library');
    const notes = student.getByRole('article', { name: 'Colour theory notes' });
    await expect(notes).toContainText(CLASS);
    await expect(student.getByRole('article', { name: `Staff handbook ${stamp}` })).toHaveCount(0);
    const fileRequest = student.context().waitForEvent('request', (r) => r.url().includes('/storage/local/'));
    await notes.getByRole('button', { name: 'Open: Colour theory notes' }).click();
    const response = await (await fileRequest).response();
    expect(response?.status()).toBe(200);
    expect(response?.headers()['content-type']).toBe('application/pdf');

    await student.goto('/notifications');
    await expect(student.getByText(`New material in ${CLASS}: Colour theory notes`)).toBeVisible();
    await teacher.goto('/instructor/library');
    await expect(teacher.getByRole('article', { name: `Staff handbook ${stamp}` })).toBeVisible();
    await expect(teacher.getByRole('article', { name: 'Colour theory notes' })).toContainText('Opened once');
  });

  test('the student checks in and out of today’s class on the phone; the teacher sees it on the list', async () => {
    const now = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    const minutes = Number(now.slice(0, 2)) * 60 + Number(now.slice(3, 5));
    test.skip(minutes < 30 || minutes > 21 * 60 + 30, 'needs a free hour before the 23:00 class');
    const at = (offset: number) => `${String(Math.floor((minutes + offset) / 60)).padStart(2, '0')}:${String((minutes + offset) % 60).padStart(2, '0')}`;
    const cls = (await call<{ id: string; name: string }[]>(admin, 'GET', 'admin/classes')).find((c) => c.name === CLASS)!;
    await call(teacher, 'POST', `classes/${cls.id}/sessions`, { date: todayIso(), startTime: at(5), endTime: at(60), topic: 'Check-in practice' });

    await student.setViewportSize({ width: 390, height: 844 });
    await student.goto('/learning');
    const meeting = student.getByRole('region', { name: 'Today’s classes' }).getByRole('listitem', { name: `${CLASS}, ${at(5)}–${at(60)}` });
    await expect(meeting).toContainText('Check-in practice');
    await meeting.getByRole('button', { name: 'Check in' }).click();
    await expect(meeting.getByText(/^Checked in at \d\d:\d\d$/)).toBeVisible();
    await expect(meeting.getByText('Present', { exact: true })).toBeVisible();
    await meeting.getByRole('button', { name: 'Check out' }).click();
    await expect(meeting.getByText(/Checked out at \d\d:\d\d/)).toBeVisible();
    await expect(meeting.getByRole('button', { name: /Check (in|out)/ })).toHaveCount(0);

    // The Attendance page has the same card and the history with the times.
    await student.goto('/learning/attendance');
    await expect(student.getByRole('region', { name: 'Today’s classes' })).toBeVisible();
    const history = student.getByRole('list', { name: 'History' });
    await expect(history.getByRole('listitem').filter({ hasText: 'Check-in practice' })).toContainText(/Checked in \d\d:\d\d · out \d\d:\d\d/);
    await expect(history.getByRole('listitem').filter({ hasText: 'Check-in practice' })).toContainText('Present');
    await student.setViewportSize({ width: 1280, height: 720 });

    await teacher.goto('/instructor/classes');
    await teacher.getByRole('region', { name: 'Today' }).getByRole('button', { name: 'Take attendance' }).click();
    const list = teacher.getByRole('dialog', { name: `Attendance: ${CLASS}` });
    await expect(list.getByText('1 student checked in from their phone.', { exact: false })).toBeVisible();
    await expect(list.getByText(/Checked in \d\d:\d\d · out \d\d:\d\d \(by the student\)/)).toBeVisible();
    await expect(list.getByRole('radio', { name: `${STUDENT.name}: Present` })).toBeChecked();
    await list.getByRole('button', { name: 'Save attendance' }).click();
    await expect(teacher.getByText('Attendance saved')).toBeVisible();
  });
});
