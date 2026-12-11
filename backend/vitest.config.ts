import { defineConfig } from 'vitest/config';

// Integration tests run only when TEST_DATABASE_URL points at a DISPOSABLE
// PostgreSQL database (it is wiped and re-created from supabase/*.sql).
const testDb = process.env.TEST_DATABASE_URL;

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: testDb ?? 'postgresql://unused:unused@127.0.0.1:1/unused',
      JWT_SECRET: 'test-only-jwt-secret-0123456789abcdef0123456789',
      PAYMENT_WEBHOOK_SECRET: 'test-only-webhook-secret-0123456789',
      STORAGE_DIR: './storage-test',
      MAX_UPLOAD_MB: '1',
      ASSESSMENT_FEE_MINOR: '5000',
      ASSESSMENT_FEE_CURRENCY: 'USD',
    },
  },
});
