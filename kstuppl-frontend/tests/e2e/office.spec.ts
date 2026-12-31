import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { OWNER, textsTo, waitForCode } from './env';

/**
 * The office, driven through the real UI: an administrator sets up a branch and a program,
 * registers a student, records a payment and checks the student's full record; a registrar limited
 * to one branch sees only that branch; a student signs up online and is approved while the
 * registrar's page updates by itself.
 */
const stamp = Date.now().toString(36);
const BRANCH = `Axum ${stamp}`;
const PROGRAM = `Web Development ${stamp}`;
const STUDENT = { name: `Abel Tesfay ${stamp}`, phone: '0911 223 344' };
const REGISTRAR = { name: 'Marta Registrar', email: `registrar.${stamp}@example.test`, password: 'Registrar-Pass-2026' };
const SELF = { name: `Saba Online ${stamp}`, email: `saba.${stamp}@example.test`, password: 'Student-Pass-2026' };

test.describe.serial('office workflow', () => {
  let contexts: BrowserContext[] = [];
  let admin: Page;
  let registrar: Page;
  let student: Page;

  test.beforeAll(async ({ browser }) => {
    contexts = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
    [admin, registrar, student] = await Promise.all(contexts.map((c) => c.newPage()));
  });
  test.afterAll(async () => {
    await Promise.all(contexts.map((c) => c.close()));
  });

  test('administrator creates a branch and a program', async () => {
    await admin.goto('/login');
    await admin.getByLabel('Phone number or email').fill(OWNER.email);
    await admin.getByLabel('Password', { exact: true }).fill(OWNER.password);
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await expect(admin).toHaveURL(/\/admin$/);

    await admin.goto('/admin/office');
    await admin.getByRole('button', { name: 'Add branch' }).click();
    await admin.getByRole('dialog').getByLabel('Name').fill(BRANCH);
    await admin.getByRole('dialog').getByLabel('Code').fill('AX');
    await admin.getByRole('dialog').getByLabel('Next student number').fill('41');
    await admin.getByRole('button', { name: 'Save' }).click();
    await expect(admin.getByRole('cell', { name: BRANCH, exact: true })).toBeVisible();

    await admin.getByRole('tab', { name: 'Payment types' }).click();
    await expect(admin.getByRole('cell', { name: 'Monthly', exact: true })).toBeVisible();

    await admin.goto('/admin/programs');
    await admin.getByRole('button', { name: 'New program' }).first().click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Name').fill(PROGRAM);
    await dialog.getByLabel('Full fee').fill('8,000');
    await dialog.getByLabel('Monthly fee').fill('3000');
    await dialog.getByLabel('Length in months').fill('3');
    await dialog.getByRole('button', { name: 'Create program' }).click();
    await expect(admin.getByRole('row', { name: new RegExp(PROGRAM) })).toContainText('8,000.00 ETB');
  });

  test('administrator registers a student and records a payment', async () => {
    await admin.goto('/admin/students');
    await admin.getByRole('button', { name: 'Register student' }).click();
    const form = admin.getByRole('dialog');
    await form.getByLabel('Full name').fill(STUDENT.name);
    await form.getByLabel('Branch').selectOption({ label: BRANCH });
    await form.getByLabel('Phone', { exact: true }).fill(STUDENT.phone);
    await form.getByLabel('Level of education').selectOption({ index: 1 });
    await form.getByLabel('Emergency contact name').fill('Letebrhan Tesfay');
    await form.getByRole('combobox', { name: /^Program/ }).selectOption({ label: PROGRAM });
    await expect(form.getByText('3 payments of 3,000.00 ETB')).toBeVisible();
    await form.getByRole('button', { name: 'Register student' }).click();
    await expect(form.getByText('AX-41', { exact: true })).toBeVisible();
    await form.getByRole('button', { name: 'Open student' }).click();

    const record = admin.getByRole('dialog');
    await expect(record.getByRole('heading', { name: STUDENT.name })).toBeVisible();
    await record.getByRole('button', { name: 'Add payment' }).click();
    const pay = admin.getByRole('dialog', { name: 'Add payment' });
    await pay.getByRole('button', { name: /Next payment: 3,000.00 ETB/ }).click();
    await pay.getByRole('button', { name: 'Save 3,000.00 ETB' }).click();
    const done = admin.getByRole('dialog', { name: 'Payment saved' });
    const receipt = admin.waitForEvent('download');
    await done.getByRole('button', { name: 'Download receipt' }).click();
    expect((await receipt).suggestedFilename()).toMatch(/\.pdf$/);
    await admin.keyboard.press('Escape');
    await admin.keyboard.press('Escape');
  });

  test('the eye icon shows the full record', async () => {
    await admin.goto('/admin/students');
    await admin.getByLabel('Search students').fill('0911223344');
    const row = admin.getByRole('row', { name: new RegExp(STUDENT.name) });
    await expect(row).toContainText('3,000.00 ETB');
    await expect(row).toContainText('6,000.00 ETB left');
    await expect(row).toContainText('On schedule');
    await row.getByRole('button', { name: `Open ${STUDENT.name}` }).click();
    const record = admin.getByRole('dialog');
    await expect(record.getByText('Letebrhan Tesfay')).toBeVisible();
    await record.getByRole('tab', { name: /Programs/ }).click();
    await expect(record.getByRole('heading', { name: PROGRAM })).toBeVisible();
    await record.getByRole('button', { name: 'Update' }).click();
    await admin.getByRole('dialog', { name: 'Progress' }).getByRole('slider').fill('40');
    await admin.getByRole('button', { name: 'Save progress' }).click();
    await expect(record.getByText('Progress 40%')).toBeVisible();
    await record.getByRole('tab', { name: /Payments/ }).click();
    await expect(record.getByRole('cell', { name: '3,000.00 ETB' })).toBeVisible();
    await record.getByRole('tab', { name: 'SMS' }).click();
    await expect(record.getByText('Welcome', { exact: true })).toBeVisible();
    await expect(record.getByText('Payment receipt')).toBeVisible();
    await expect(record.getByText('Sent', { exact: true })).toHaveCount(2);
    await record.getByRole('tab', { name: 'History' }).click();
    await expect(record.getByText('Recorded a payment')).toBeVisible();
    await admin.keyboard.press('Escape');

    await admin.goto('/admin/finance');
    await expect(admin.getByText('3,000.00 ETB').first()).toBeVisible();
  });

  test('a registrar limited to another branch does not see the student', async () => {
    await admin.goto('/admin/users');
    await admin.getByRole('button', { name: 'Invite staff' }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Full name').fill(REGISTRAR.name);
    await dialog.getByLabel('Email', { exact: true }).fill(REGISTRAR.email);
    await dialog.getByLabel('Role').selectOption('REGISTRAR');
    await dialog.getByLabel('Branch').selectOption({ label: 'Shire' });
    await dialog.getByRole('button', { name: 'Create invitation' }).click();
    const link = dialog.getByLabel('Setup link');
    await expect(link).toHaveValue(/\/accept-invite\?token=/);
    const url = new URL(await link.inputValue());

    await registrar.goto(url.pathname + url.search);
    await registrar.getByLabel('New password', { exact: true }).fill(REGISTRAR.password);
    await registrar.getByLabel('Repeat the password', { exact: true }).fill(REGISTRAR.password);
    await registrar.getByRole('button', { name: 'Activate account' }).click();
    await expect(registrar).toHaveURL(/\/admin\/students$/);
    await expect(registrar.getByText('No students yet')).toBeVisible();
    await expect(registrar.getByText('Shire branch')).toBeVisible();
    await expect(registrar.getByRole('link', { name: 'Finance report' })).toHaveCount(0);
  });

  test('a student signs up online and the registrar approves without refreshing', async () => {
    await student.goto('/register');
    await student.getByLabel('Full name').fill(SELF.name);
    await student.getByLabel('Email address').fill(SELF.email);
    await student.getByLabel('Phone number').fill('0922 334 455');
    await student.getByLabel('Nearest branch').selectOption({ label: 'Shire' });
    await student.getByLabel('Password', { exact: true }).fill(SELF.password);
    await student.getByLabel('I am 18 years of age or older').check();
    await student.getByLabel(/I accept the/).check();
    const seen = (await textsTo('0922 334 455')).length;
    await student.getByRole('button', { name: 'Send code' }).click();
    await expect(student.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
    await student.getByLabel('Code from the SMS').fill(await waitForCode('0922 334 455', seen));
    await student.getByRole('button', { name: 'Create account' }).click();
    await expect(student).toHaveURL(/\/onboarding/);
    // The registrar's open page shows the new student by itself, well before the one-minute check.
    await expect(registrar.getByRole('row', { name: new RegExp(SELF.name) })).toBeVisible({ timeout: 10_000 });

    for (let i = 0; i < 3; i++) await student.getByRole('button', { name: 'Continue' }).click();
    await student.getByRole('combobox', { name: /Program/ }).selectOption({ label: PROGRAM });
    await student.getByLabel('All at once').check();
    await student.getByLabel(/I agree to pay/).check();
    await student.getByRole('button', { name: 'Finish and explore courses' }).click();
    await expect(student).toHaveURL(/\/learning\/programs$/);
    await expect(student.getByText('Waiting for the office')).toBeVisible();

    const row = registrar.getByRole('row', { name: new RegExp(SELF.name) });
    await expect(row).toContainText(PROGRAM, { timeout: 10_000 });
    await row.getByRole('button', { name: `Open ${SELF.name}` }).click();
    const record = registrar.getByRole('dialog');
    await record.getByRole('tab', { name: /Programs/ }).click();
    await record.getByRole('button', { name: 'Approve' }).click();
    await registrar.getByRole('button', { name: 'Start program' }).click();
    await expect(student.getByText('Studying')).toBeVisible({ timeout: 10_000 });
    await expect(student.getByText('8,000.00 ETB').first()).toBeVisible();
  });

  test('the student pays part of the fee online and gets a receipt', async () => {
    await admin.goto('/admin/settings');
    await admin.getByLabel('Accept online payments (requires Chapa credentials)').check();
    await admin.getByRole('button', { name: /^Save 1 change/ }).click();
    await expect(admin.getByRole('button', { name: 'Save changes' })).toBeDisabled();

    await student.goto('/learning/programs');
    await student.getByRole('button', { name: 'Pay online' }).click();
    const pay = student.getByRole('dialog');
    await expect(pay.getByRole('button', { name: 'Pay 8,000.00 ETB with Chapa' })).toBeVisible();
    await pay.getByLabel('Amount').fill('5');
    await expect(pay.getByText('Enter an amount from 10.00 ETB to 8,000.00 ETB')).toBeVisible();
    await pay.getByLabel('Amount').fill('3000');
    // Chapa's page (a stand-in here) sends the student back, and the payment is confirmed with Chapa.
    await pay.getByRole('button', { name: 'Pay 3,000.00 ETB with Chapa' }).click();
    await expect(student).toHaveURL(/\/checkout\/return\?order=/);
    await expect(student.getByRole('heading', { name: 'Payment confirmed' })).toBeVisible();
    await expect(student.getByText(/with receipt RCP-\d{6}\. Remaining balance: 5,000\.00 ETB\./)).toBeVisible();
    await expect(student.getByRole('button', { name: 'Download receipt' })).toBeVisible();

    await student.getByRole('link', { name: 'Back to my training' }).click();
    await expect(student.getByText('5,000.00 ETB').first()).toBeVisible();
    await expect(student.getByRole('row', { name: /Monthly|Premium/ }).filter({ hasText: '3,000.00 ETB' })).toBeVisible();
  });

  test('the administrator sends a test SMS from the connection tab', async () => {
    await admin.goto('/admin/sms');
    await admin.getByRole('tab', { name: 'Connection' }).click();
    await expect(admin.getByText('Geez SMS', { exact: true })).toBeVisible();
    await expect(admin.getByText('1,250')).toBeVisible();
    await admin.getByLabel('Phone number').fill('0911 000 111');
    await admin.getByRole('button', { name: 'Send test' }).click();
    await expect(admin.getByText('Test SMS sent')).toBeVisible();
  });

  test('a learner signs up with a phone number only, signs in with it and resets the password by SMS', async ({ browser }) => {
    const phone = '0933 445 566';
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto('/register');
    await page.getByLabel('Full name').fill(`Lemlem Phone ${stamp}`);
    await page.getByLabel('Phone number').fill(phone);
    await page.getByLabel('Nearest branch').selectOption({ label: 'Shire' });
    await page.getByLabel('Password', { exact: true }).fill('Phone-Learner-2026');
    await page.getByLabel('I am 18 years of age or older').check();
    await page.getByLabel(/I accept the/).check();
    let seen = (await textsTo(phone)).length;
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByText('0933 445 566')).toBeVisible();
    await page.getByLabel('Code from the SMS').fill('000000' === (await waitForCode(phone, seen)) ? '111111' : '000000');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Wrong or expired code')).toBeVisible();
    await page.getByLabel('Code from the SMS').fill(await waitForCode(phone, seen));
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/onboarding/);
    await context.clearCookies();

    // Sign in with the number written another way.
    await page.goto('/login');
    await page.getByLabel('Phone number or email').fill('+251933445566');
    await page.getByLabel('Password', { exact: true }).fill('Phone-Learner-2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/(onboarding|learning)/);
    await context.clearCookies();

    // Forgotten password: a code by SMS, then a new password.
    await page.goto('/forgot-password');
    await page.getByLabel('Phone number or email').fill(phone);
    seen = (await textsTo(phone)).length;
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('Code from the SMS').fill(await waitForCode(phone, seen));
    await page.getByLabel('New password', { exact: true }).fill('Phone-Learner-New-2026');
    await page.getByLabel('Repeat the new password').fill('Phone-Learner-New-2026');
    await page.getByRole('button', { name: 'Set new password' }).click();
    await expect(page.getByRole('heading', { name: 'Password changed' })).toBeVisible();
    await page.getByRole('link', { name: 'Sign in' }).click();
    await page.getByLabel('Phone number or email').fill(phone);
    await page.getByLabel('Password', { exact: true }).fill('Phone-Learner-New-2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/(onboarding|learning)/);

    // The account page shows the confirmed phone and offers to add an email.
    await page.goto('/account/security');
    await expect(page.getByText('Confirmed')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add email' })).toBeVisible();
    await context.close();
  });
});
