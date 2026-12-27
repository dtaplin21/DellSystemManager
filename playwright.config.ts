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

const PRODUCTION_HOSTS = ['dellsystemmanager.vercel.app'];
const LOCAL_BASE_URL = 'http://localhost:3000';
const configuredBaseURL =
  process.env.PLAYWRIGHT_TEST_BASE_URL || process.env.STAGING_BASE_URL || '';

function isProductionUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return PRODUCTION_HOSTS.includes(host);
  } catch {
    return PRODUCTION_HOSTS.some(host => url.includes(host));
  }
}

if (configuredBaseURL && isProductionUrl(configuredBaseURL)) {
  throw new Error(
    'Playwright refused the production host. Set PLAYWRIGHT_TEST_BASE_URL to the staging site.'
  );
}

if (process.env.CI && !configuredBaseURL) {
  throw new Error(
    'CI browser tests require PLAYWRIGHT_TEST_BASE_URL or STAGING_BASE_URL pointing at staging, not production.'
  );
}

const baseURL = configuredBaseURL || LOCAL_BASE_URL;
const useLocalWebServer = baseURL.includes('localhost') || baseURL.includes('127.0.0.1');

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

  // Web server configuration
  ...(useLocalWebServer
    ? {
        webServer: {
          command: 'npm run dev:all',
          url: 'http://localhost:3000',
          reuseExistingServer: !process.env.CI,
          timeout: 120 * 1000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
      }
    : {}),
});
