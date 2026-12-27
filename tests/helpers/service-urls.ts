/**
 * Centralized service base URLs for E2E tests.
 *
 * Browser tests must target staging or localhost. Production hosts are refused
 * so a missing secret cannot send CI traffic at the live site.
 */
const trimTrailingSlash = (url: string) => url.replace(/\/+$/, '');

const PRODUCTION_MARKERS = [
  'dellsystemmanager.vercel.app',
  'geosyntec-backend-ugea.onrender.com',
  'geosyntec-backend.onrender.com',
];

function refuseProduction(url: string, label: string): string {
  const lowered = url.toLowerCase();
  if (PRODUCTION_MARKERS.some(marker => lowered.includes(marker))) {
    throw new Error(
      `${label} refused the production host (${url}). Point Playwright at staging or localhost.`
    );
  }
  return trimTrailingSlash(url);
}

function requiredCiUrl(value: string | undefined, label: string, localFallback: string): string {
  const configured = (value || '').trim();
  if (configured) {
    return refuseProduction(configured, label);
  }
  if (process.env.CI) {
    throw new Error(`${label} is required in CI and must point at staging, not production.`);
  }
  return localFallback;
}

export const FRONTEND_BASE_URL = requiredCiUrl(
  process.env.PLAYWRIGHT_TEST_BASE_URL || process.env.STAGING_BASE_URL,
  'PLAYWRIGHT_TEST_BASE_URL',
  'http://localhost:3000'
);

export const BACKEND_BASE_URL = requiredCiUrl(
  process.env.PLAYWRIGHT_BACKEND_URL ||
    process.env.STAGING_BACKEND_URL ||
    process.env.NEXT_PUBLIC_BACKEND_URL,
  'PLAYWRIGHT_BACKEND_URL',
  'http://localhost:8003'
);

export const AI_SERVICE_BASE_URL = requiredCiUrl(
  process.env.PLAYWRIGHT_AI_SERVICE_URL ||
    process.env.STAGING_AI_SERVICE_URL ||
    process.env.NEXT_PUBLIC_AI_SERVICE_URL,
  'PLAYWRIGHT_AI_SERVICE_URL',
  'http://localhost:5001'
);
