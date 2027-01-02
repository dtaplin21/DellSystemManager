import { defineConfig, devices } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { config as loadEnv } from 'dotenv';

/**
 * Playwright Configuration for GeoSynth QC Pro
 * Water Board-grade compliance testing
 */
// Load local Playwright env (NOT committed). This lets you set TEST_USER_EMAIL/PASSWORD
// without exporting them every time.
const playwrightEnvPath = path.resolve(process.cwd(), '.env.playwright');
if (fs.existsSync(playwrightEnvPath)) {
  loadEnv({ path: playwrightEnvPath });
}

const PRODUCTION_MARKERS = [
  'dellsystemmanager.vercel.app',
  'geosyntec-backend-ugea.onrender.com',
  'geosyntec-backend.onrender.com',
  'chfdozvsvltdmglcuoqf',
];
const LOCAL_BASE_URL = 'http://localhost:3000';
const configuredBaseURL =
  process.env.PLAYWRIGHT_TEST_BASE_URL || process.env.STAGING_BASE_URL || '';

function isProductionUrl(url: string): boolean {
  const lowered = url.toLowerCase();
  return PRODUCTION_MARKERS.some(marker => lowered.includes(marker));
}

if (configuredBaseURL && isProductionUrl(configuredBaseURL)) {
  throw new Error(
    'Playwright refused the production host. Point PLAYWRIGHT_TEST_BASE_URL at localhost or staging.'
  );
}

const baseURL = configuredBaseURL || LOCAL_BASE_URL;
const useLocalWebServer = baseURL.includes('localhost') || baseURL.includes('127.0.0.1');
const skipWebServer = process.env.PLAYWRIGHT_SKIP_WEBSERVER === '1';
const configuredSupabaseUrls = [
  process.env.PLAYWRIGHT_SUPABASE_URL,
  process.env.STAGING_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_URL,
  process.env.DATABASE_URL,
].filter((value): value is string => Boolean(value && value.trim()));

for (const candidate of configuredSupabaseUrls) {
  if (isProductionUrl(candidate)) {
    throw new Error(
      'Playwright refused the production Supabase host. Point Auth and database URLs at localhost or the staging branch.'
    );
  }
}

export default defineConfig({
  testDir: './tests/e2e',

  // Test execution settings
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,

  // Reporting
  reporter: [['html'], ['list'], ...(process.env.CI ? [['github'] as const] : [])],

  // Test timeout - increased for AI tests that may take longer
  timeout: 120 * 1000, // 2 minutes for AI tests
  expect: {
    timeout: 10000, // 10 seconds for assertions
  },

  use: {
    // Base URL for all tests
    baseURL,
    extraHTTPHeaders: process.env.VERCEL_AUTOMATION_BYPASS_SECRET
      ? {
          'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
          'x-vercel-set-bypass-cookie': 'true',
        }
      : undefined,

    // Trace and debugging
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',

    // Viewport
    viewport: { width: 1280, height: 720 },

    // Action timeout
    actionTimeout: 10000,
  },

  // Projects for different browsers
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    // Uncomment when needed for cross-browser testing
    // {
    //   name: 'firefox',
    //   use: { ...devices['Desktop Firefox'] },
    // },
    // {
    //   name: 'webkit',
    //   use: { ...devices['Desktop Safari'] },
    // },
  ],

  // Web server configuration. CI boots the stack in the workflow, matching Procore.
  ...(useLocalWebServer && !skipWebServer
    ? {
        webServer: {
          command: 'npm run dev:all',
          url: 'http://localhost:3000',
          reuseExistingServer: !process.env.CI,
          timeout: 180 * 1000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
      }
    : {}),
});
