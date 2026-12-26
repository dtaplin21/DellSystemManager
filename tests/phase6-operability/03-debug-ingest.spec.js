'use strict';

const { findMatches } = require('./helpers/scan');
const { readRepoFile } = require('./helpers/source');

const INGEST_URL = /127\.0\.0\.1:7242\/ingest\/84023283-6bf6-4478-bbf7-27311cfc4893/;
const INGEST_HOST = /127\.0\.0\.1:7242/;
const DEBUG_LOG_WRITE = /\/Users\/dtaplin21\/DellSystemManager\/\.cursor\/debug\.log|\.cursor\/debug\.log/;

describe('P6-03 runtime debug ingest and machine-local debug logs must be absent', () => {
  test('application source contains zero runtime ingest URLs', () => {
    expect(findMatches(INGEST_URL)).toEqual([]);
    expect(findMatches(INGEST_HOST)).toEqual([]);
  });

  test('named runtime ingest locations no longer post to the debug collector', () => {
    const named = [
      'frontend/src/app/dashboard/settings/page.tsx',
      'frontend/src/lib/telemetry.ts',
      'backend/routes/mobile.js',
      'backend/routes/settings.js',
      'backend/services/formReviewService.js',
      'backend/services/formAutomationService.js',
      'backend/services/automationWorker.js',
    ];
    named.forEach((relativePath) => {
      const source = readRepoFile(relativePath);
      expect(source).not.toMatch(INGEST_HOST);
    });
  });

  test('application source does not write machine-local debug logs', () => {
    expect(findMatches(DEBUG_LOG_WRITE)).toEqual([]);
    expect(readRepoFile('backend/routes/settings.js')).not.toContain(
      '/Users/dtaplin21/DellSystemManager/.cursor/debug.log'
    );
  });
});
