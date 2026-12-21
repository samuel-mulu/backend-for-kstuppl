import { defineConfig } from 'vitest/config';

/**
 * Tests run against the isolated `kstuppl_test` database, which the global setup resets.
 * Never point TEST_DATABASE_URL at a database that holds real data.
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://kstuppl:local_password@localhost:5432/kstuppl_test';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['tests/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl,
      JWT_ACCESS_SECRET: 'test-only-secret-that-is-long-enough-1234567890',
      EMAIL_TRANSPORT: 'memory',
      SMS_TRANSPORT: 'memory',
      STORAGE_DRIVER: 'local',
      LOCAL_STORAGE_DIR: './.test-storage',
      APP_ORIGIN: 'http://localhost:3000',
      API_PUBLIC_URL: 'http://localhost:4000',
      ADMIN_EMAIL: 'owner@kstuppl.test',
      ADMIN_PASSWORD: 'Owner-Test-Credential-2026!',
      CHAPA_SECRET_KEY: '',
      CHAPA_WEBHOOK_SECRET: 'test-webhook-secret',
      GATEWAY_SECRET: 'test-gateway-secret-that-is-long-enough-123',
    },
  },
});
