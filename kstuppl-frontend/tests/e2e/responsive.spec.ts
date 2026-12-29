import { expect, test, type Page } from '@playwright/test';
import { OWNER } from './env';

/**
 * Layout checks at phone, tablet and desktop widths: no horizontal scrolling, navigation reachable,
 * and a full-page screenshot of each page for visual review (written to test-results/).
 */
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

const PUBLIC = ['/', '/courses', '/categories', '/paths', '/free', '/pricing', '/teach', '/verify', '/login', '/register', '/contact', '/faq'];
const STAFF = ['/admin', '/admin/students', '/admin/student-payments', '/admin/programs', '/admin/office', '/admin/sms', '/admin/accounting', '/admin/finance', '/admin/permissions', '/admin/users', '/admin/courses', '/admin/reports', '/admin/settings'];

async function expectNoHorizontalScroll(page: Page, path: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${path} scrolls horizontally by ${overflow}px`).toBeLessThanOrEqual(1);
}

const slug = (path: string) => (path === '/' ? 'home' : path.slice(1).replace(/\//g, '-'));

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name} ${vp.width}px`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('public pages fit the screen', async ({ page }, info) => {
      for (const path of PUBLIC) {
        const res = await page.goto(path);
        expect(res?.status(), path).toBeLessThan(400);
        await expect(page.locator('main')).toBeVisible();
        await expectNoHorizontalScroll(page, path);
        await page.screenshot({ path: info.outputPath(`${vp.name}-${slug(path)}.png`), fullPage: true });
      }
    });

    test('primary navigation is reachable', async ({ page }) => {
      await page.goto('/');
      if (vp.width < 1024) {
        await page.getByRole('button', { name: /menu/i }).first().click();
        await expect(page.getByRole('dialog').getByRole('link', { name: /courses/i }).first()).toBeVisible();
      } else {
        await expect(page.getByRole('banner').getByRole('link', { name: /courses/i }).first()).toBeVisible();
      }
    });

    test('administration workspace fits the screen', async ({ page }, info) => {
      await page.goto('/login');
      await page.getByLabel('Phone number or email').fill(OWNER.email);
      await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/admin$/);
      for (const path of STAFF) {
        await page.goto(path);
        await expect(page.locator('main h1').first()).toBeVisible();
        await expectNoHorizontalScroll(page, path);
        await page.screenshot({ path: info.outputPath(`${vp.name}-${slug(path)}.png`), fullPage: true });
      }
    });
  });
}
