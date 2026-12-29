import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { OWNER, textsTo, waitForCode } from './env';

/**
 * The complete platform workflow, driven through the real UI against the real API:
 * super admin → invites instructor → instructor builds and submits a course → admin reviews and
 * publishes → learner registers, enrolls, studies, passes a quiz and submits an assignment →
 * instructor grades → certificate issued → anyone verifies it publicly.
 */

const stamp = Date.now().toString(36);
const INSTRUCTOR = { name: 'Selam Instructor', email: `instructor.${stamp}@example.test`, password: 'Instructor-Pass-2026' };
const LEARNER = { name: 'Hana Learner', email: `learner.${stamp}@example.test`, password: 'Learner-Pass-2026' };
const COURSE = `Foundations of Bookkeeping ${stamp}`;
const LESSONS = { article: 'Why bookkeeping matters', quiz: 'Check your understanding', assignment: 'Record a week of transactions' };
const CORRECT = 'Assets = Liabilities + Equity';

test.describe.serial('complete learning workflow', () => {
  let contexts: BrowserContext[] = [];
  let admin: Page;
  let instructor: Page;
  let learner: Page;
  let inviteUrl = '';
  let courseEditorUrl = '';
  let coursePublicPath = '';
  let certificateCode = '';

  test.beforeAll(async ({ browser }) => {
    contexts = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
    [admin, instructor, learner] = await Promise.all(contexts.map((c) => c.newPage()));
  });
  test.afterAll(async () => {
    await Promise.all(contexts.map((c) => c.close()));
  });

  test('super administrator signs in', async () => {
    await admin.goto('/login');
    await admin.getByLabel('Phone number or email').fill(OWNER.email);
    await admin.getByLabel('Password', { exact: true }).fill(OWNER.password);
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await expect(admin).toHaveURL(/\/admin$/);
    await expect(admin.getByRole('heading', { name: 'Overview' })).toBeVisible();
  });

  test('administrator invites an instructor', async () => {
    await admin.goto('/admin/users');
    await admin.getByRole('button', { name: 'Invite staff' }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Full name').fill(INSTRUCTOR.name);
    await dialog.getByLabel('Email', { exact: true }).fill(INSTRUCTOR.email);
    await dialog.getByRole('button', { name: 'Create invitation' }).click();
    const link = dialog.getByLabel('Setup link');
    await expect(link).toHaveValue(/\/accept-invite\?token=/);
    inviteUrl = new URL(await link.inputValue()).pathname + new URL(await link.inputValue()).search;
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(admin.getByRole('link', { name: INSTRUCTOR.name })).toBeVisible();
  });

  test('instructor activates the account', async () => {
    await instructor.goto(inviteUrl);
    await instructor.getByLabel('New password', { exact: true }).fill(INSTRUCTOR.password);
    await instructor.getByLabel('Repeat the password', { exact: true }).fill(INSTRUCTOR.password);
    await instructor.getByRole('button', { name: 'Activate account' }).click();
    await expect(instructor).toHaveURL(/\/instructor$/);
  });

  test('instructor builds a course with the guided builder', async () => {
    await instructor.goto('/instructor/courses');
    await instructor.getByRole('button', { name: 'New course' }).click();
    await instructor.getByRole('dialog').getByLabel('Course title').fill(COURSE);
    await instructor.getByRole('button', { name: 'Create draft' }).click();
    await expect(instructor).toHaveURL(/\/instructor\/courses\/[0-9a-f-]{36}/);
    courseEditorUrl = new URL(instructor.url()).pathname;

    // Basic information
    await instructor
      .getByLabel('Course description')
      .fill('A practical introduction to bookkeeping for small businesses in Ethiopia: recording transactions, keeping a cash book and reading a simple balance sheet.');
    for (const outcome of ['Record daily sales and expenses in a cash book', 'Explain the accounting equation']) {
      await instructor.getByLabel('New Outcome').fill(outcome);
      await instructor.getByLabel('New Outcome').press('Enter');
    }
    await instructor.getByRole('button', { name: 'Save and continue' }).click();
    await expect(instructor).toHaveURL(/step=classification/);

    // Classification
    await instructor.getByLabel('Main education category').selectOption({ index: 1 });
    await instructor.getByLabel('Teaching language').selectOption({ index: 1 });
    await instructor.getByRole('button', { name: 'Save and continue' }).click();
    await expect(instructor).toHaveURL(/step=pricing/);

    // Curriculum: one section with a reading, a quiz and an assignment
    await instructor.goto(`${courseEditorUrl}?step=curriculum`);
    await instructor.getByLabel('Add section').fill('Unit 1: Recording transactions');
    await instructor.getByRole('button', { name: 'Add section' }).click();
    await expect(instructor.getByText('Unit 1: Recording transactions').first()).toBeVisible();
    // Adding a lesson opens its editor straight away.
    const addLesson = async (title: string, type: 'ARTICLE' | 'QUIZ' | 'ASSIGNMENT') => {
      await instructor.getByLabel('New lesson title').fill(title);
      await instructor.getByLabel('Lesson type').selectOption(type);
      await instructor.getByRole('button', { name: 'Add lesson' }).click();
      const sheet = instructor.getByRole('dialog');
      await expect(sheet.getByRole('heading', { name: title })).toBeVisible();
      return sheet;
    };
    const closeSheet = async () => {
      await instructor.keyboard.press('Escape');
      await expect(instructor.getByRole('dialog')).toHaveCount(0);
    };

    // Reading content
    let sheet = await addLesson(LESSONS.article, 'ARTICLE');
    await sheet.getByLabel('Lesson text').fill('Every business decision starts with knowing where money came from and where it went. This lesson shows how a simple daily record answers both questions.');
    await sheet.getByRole('button', { name: 'Save lesson' }).click();
    await expect(sheet.getByRole('button', { name: 'Save lesson' })).toBeDisabled();
    await closeSheet();

    // Quiz question
    sheet = await addLesson(LESSONS.quiz, 'QUIZ');
    await sheet.getByRole('button', { name: 'Add question' }).first().click();
    await sheet.getByLabel('Question', { exact: true }).fill('Which statement is the accounting equation?');
    await sheet.getByLabel('Option 1', { exact: true }).fill(CORRECT);
    await sheet.getByLabel('Option 2', { exact: true }).fill('Assets = Revenue − Expenses');
    await sheet.getByRole('button', { name: 'Add question' }).last().click();
    await expect(sheet.getByText('Which statement is the accounting equation?')).toBeVisible();
    await closeSheet();

    // Assignment brief
    sheet = await addLesson(LESSONS.assignment, 'ASSIGNMENT');
    await sheet.getByLabel('Instructions').fill('Record one week of sales and expenses for a small shop in a cash book and explain the closing balance.');
    await sheet.getByRole('button', { name: 'Save assignment' }).click();
    await expect(sheet.getByRole('button', { name: 'Save assignment' })).toBeDisabled();
    await closeSheet();
    for (const title of Object.values(LESSONS)) await expect(instructor.getByRole('button', { name: new RegExp(title) }).first()).toBeVisible();
  });

  test('instructor submits the course for review', async () => {
    await instructor.goto(`${courseEditorUrl}?step=submit`);
    await expect(instructor.getByRole('heading', { name: 'Readiness checklist' })).toBeVisible();
    await instructor.getByRole('button', { name: 'Submit for review' }).click();
    await expect(instructor.getByRole('button', { name: 'Submit for review' })).toHaveCount(0);
  });

  test('administrator reviews and publishes the course', async () => {
    await admin.goto('/admin/courses');
    await admin.getByRole('link', { name: COURSE }).click();
    await admin.getByRole('button', { name: 'Record decision' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Approve and publish' }).click();
    const publicLink = admin.getByRole('link', { name: 'Public page' });
    await expect(publicLink).toBeVisible();
    coursePublicPath = (await publicLink.getAttribute('href'))!;
    expect(coursePublicPath).toMatch(/^\/courses\//);
  });

  test('learner registers and enrolls for free', async () => {
    await learner.goto('/register');
    await learner.getByLabel('Full name').fill(LEARNER.name);
    await learner.getByLabel('Email address').fill(LEARNER.email);
    await learner.getByLabel('Phone number').fill('0911 000 001');
    await learner.getByLabel('Nearest branch').selectOption({ label: 'Mekelle' });
    await learner.getByLabel('Password', { exact: true }).fill(LEARNER.password);
    await learner.getByLabel('I am 18 years of age or older').check();
    await learner.getByLabel(/I accept the/).check();
    const seen = (await textsTo('0911 000 001')).length;
    await learner.getByRole('button', { name: 'Send code' }).click();
    await learner.getByLabel('Code from the SMS').fill(await waitForCode('0911 000 001', seen));
    await learner.getByRole('button', { name: 'Create account' }).click();
    await expect(learner).toHaveURL(/\/onboarding/);
    await learner.getByRole('button', { name: 'Skip for now' }).click();
    await expect(learner).toHaveURL(/\/learning/);

    await learner.goto(coursePublicPath);
    await expect(learner.getByRole('heading', { name: COURSE })).toBeVisible();
    await learner.getByRole('button', { name: 'Enroll for free' }).click();
    await expect(learner).toHaveURL(/\/learn\//);
  });

  test('learner completes the reading, passes the quiz and submits the assignment', async () => {
    await learner.getByRole('button', { name: new RegExp(LESSONS.article) }).first().click();
    await learner.getByRole('button', { name: 'Mark as complete' }).click();
    await expect(learner.locator('#main').getByText('Completed', { exact: true }).first()).toBeVisible();

    await learner.getByRole('button', { name: new RegExp(LESSONS.quiz) }).first().click();
    await learner.getByRole('button', { name: 'Start quiz' }).click();
    await learner.getByText(CORRECT, { exact: true }).click();
    await learner.getByRole('button', { name: 'Submit answers' }).click();
    await learner.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
    await expect(learner.getByText(/Passed — best score 100%/)).toBeVisible();

    await learner.getByRole('button', { name: new RegExp(LESSONS.assignment) }).first().click();
    await learner.getByLabel('Written response').fill('Opening balance 2,000 ETB. Sales 5,400 ETB, expenses 3,150 ETB. Closing balance 4,250 ETB because receipts exceeded payments by 2,250 ETB.');
    await learner.getByRole('button', { name: 'Submit for grading' }).click();
    await expect(learner.getByText('Awaiting grade')).toBeVisible();
  });

  test('instructor grades the submission', async () => {
    await instructor.goto('/instructor/submissions');
    await instructor.getByRole('link', { name: LEARNER.name }).click();
    await instructor.getByLabel('Score', { exact: true }).fill('90');
    await instructor.getByLabel('Feedback', { exact: true }).fill('Clear records and a correct closing balance. Well done.');
    await instructor.getByRole('button', { name: 'Save grade' }).click();
    await expect(instructor.getByText('Passed', { exact: true })).toBeVisible();
  });

  test('learner receives a certificate', async () => {
    await learner.goto('/learning/certificates');
    await expect(learner.getByText(COURSE)).toBeVisible();
    const code = learner.locator('dd.font-mono').first();
    await expect(code).toHaveText(/\S+/);
    certificateCode = (await code.textContent())!.trim();
  });

  test('anyone can verify the certificate publicly', async ({ browser }) => {
    const anonymous = await browser.newContext();
    const page = await anonymous.newPage();
    await page.goto(`/verify/${certificateCode}`);
    await expect(page.getByRole('heading', { name: 'This certificate is genuine' })).toBeVisible();
    await expect(page.getByText(LEARNER.name)).toBeVisible();
    await anonymous.close();
  });

  test('access control holds: a learner cannot open the admin API or workspace', async () => {
    const res = await learner.request.get('/api/backend/admin/overview');
    expect(res.status()).toBe(403);
    await learner.goto('/admin');
    await expect(learner.getByText('You do not have access to this area')).toBeVisible();
  });
});
