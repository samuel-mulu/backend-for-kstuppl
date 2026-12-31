import { defineConfig, devices } from '@playwright/test';
import { FAKE_SERVICES_PORT, OWNER } from './tests/e2e/env';

/**
 * End-to-end suite. It runs the real API and the production web build against an isolated
 * database (`kstuppl_e2e_test`), which is recreated before every run. It never touches the
 * development database.
 *
 * Browsers: uses the locally installed Google Chrome (`channel: 'chrome'`). Set PW_CHANNEL to
 * another channel, or run `npx playwright install chromium` and set PW_CHANNEL=chromium.
 *
 * Build first with the API address the browser will use for live updates, because it is part of the
 * security policy: `LIVE_URL=http://localhost:4100 npm run build`. The web server uses `next start`.
 */
const API_PORT = Number(process.env.E2E_API_PORT ?? 4100);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3100);
const WEB = `http://localhost:${WEB_PORT}`;
const API = `http://localhost:${API_PORT}`;
/** Stand-in for Chapa and Geez SMS. */
const FAKE = `http://localhost:${FAKE_SERVICES_PORT}`;

const channel = process.env.PW_CHANNEL ?? 'chrome';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(channel === 'chromium' ? {} : { channel }),
  },
  projects: [
    { name: 'workflow', testMatch: /workflow\.spec\.ts/, use: { ...devices['Desktop Chrome'], ...(channel === 'chromium' ? {} : { channel }) } },
    { name: 'office', testMatch: /office\.spec\.ts/, use: { ...devices['Desktop Chrome'], ...(channel === 'chromium' ? {} : { channel }) } },
    { name: 'classes', testMatch: /classes\.spec\.ts/, use: { ...devices['Desktop Chrome'], ...(channel === 'chromium' ? {} : { channel }) } },
    { name: 'responsive', testMatch: /responsive\.spec\.ts/, dependencies: ['workflow', 'office'], use: { ...(channel === 'chromium' ? {} : { channel }) } },
  ],
  webServer: [
    {
      // Recreates the isolated database, then serves the API.
      command: 'npx tsx scripts/prepare-e2e-db.ts && npx tsx src/server.ts',
      cwd: '../kstuppl-backend',
      url: `${API}/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        NODE_ENV: 'development',
        LOG_LEVEL: 'warn',
        // Every test browser shares one address, so the per-address request ceiling is raised here.
        API_RATE_LIMIT: '6000',
        PORT: String(API_PORT),
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgresql://kstuppl:local_password@localhost:5432/kstuppl_e2e_test',
        E2E_DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgresql://kstuppl:local_password@localhost:5432/kstuppl_e2e_test',
        ADMIN_EMAIL: OWNER.email,
        ADMIN_PASSWORD: OWNER.password,
        JWT_ACCESS_SECRET: 'e2e-only-secret-that-is-long-enough-0987654321',
        APP_ORIGIN: WEB,
        API_PUBLIC_URL: API,
        EMAIL_TRANSPORT: 'log',
        // Geez SMS itself cannot be used in tests either: text messages go to the same stand-in.
        SMS_TRANSPORT: 'geez',
        GEEZSMS_TOKEN: 'e2e-only-token',
        GEEZSMS_URL: `${FAKE}/api/v1/sms/send`,
        STORAGE_DRIVER: 'local',
        LOCAL_STORAGE_DIR: './.e2e-storage',
        // Chapa itself cannot be used in tests: checkout talks to the stand-in below.
        CHAPA_SECRET_KEY: 'CHASECK_TEST-e2e-only',
        CHAPA_WEBHOOK_SECRET: '',
        CHAPA_BASE_URL: `${FAKE}/v1`,
      },
    },
    {
      command: 'node tests/e2e/fake-services.mjs',
      url: `${FAKE}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { FAKE_CHAPA_PORT: String(FAKE_SERVICES_PORT) },
    },
    {
      command: `npx next start -p ${WEB_PORT}`,
      url: WEB,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { BACKEND_URL: `${API}/api/v1`, APP_ORIGIN: WEB, COOKIE_SECURE: 'false' },
    },
  ],
});
