'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { collectLogText, assertNoSecretPrefixLeak } = require('./helpers/assertions');
const { SENTINEL_DATABASE_URL, SENTINEL_REDIS_URL } = require('./helpers/isolation-guard');

function captureLogs() {
  const entries = [];
  const originals = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  ['log', 'info', 'warn', 'error', 'debug'].forEach((method) => {
    console[method] = (...args) => {
      entries.push(args);
    };
  });

  const logger = require('../../backend/lib/logger');
  const loggerOriginals = {};
  ['debug', 'info', 'warn', 'error'].forEach((level) => {
    loggerOriginals[level] = logger[level];
    logger[level] = (message, meta) => {
      entries.push([level, message, meta]);
      return loggerOriginals[level](message, meta);
    };
  });

  return {
    entries,
    restore() {
      Object.assign(console, originals);
      Object.assign(logger, loggerOriginals);
    },
    text() {
      return collectLogText(entries);
    },
  };
}

describe('P2-13 Secret prefix logging', () => {
  let harness;

  beforeAll(async () => {
    process.env.PHASE2_AUTHZ_LOG_LEVEL = 'debug';
    process.env.LOG_LEVEL = 'debug';
    harness = await createHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('AI chat path does not log bearer token prefixes', async () => {
    const capture = captureLogs();
    try {
      await harness.request('POST', '/api/ai/chat', {
        headers: authHeader(OWNER_A.token),
        body: { projectId: PROJECT_A_ID, message: 'Summarize my panels' },
      });
    } finally {
      capture.restore();
    }
    assertNoSecretPrefixLeak(capture.text(), [OWNER_A.token, `Bearer ${OWNER_A.token}`]);
    expect(capture.text()).not.toContain(OWNER_A.token.substring(0, 20));
    expect(capture.text()).not.toContain('tokenPreview');
  });

  test('db-test does not log connection-string prefixes', async () => {
    const capture = captureLogs();
    try {
      await harness.request('GET', '/api/system/db-test', {
        headers: authHeader(OWNER_A.token),
      });
    } finally {
      capture.restore();
    }
    assertNoSecretPrefixLeak(capture.text(), [SENTINEL_DATABASE_URL]);
    expect(capture.text()).not.toContain(SENTINEL_DATABASE_URL.substring(0, 20));
  });

  test('jobQueue does not log connection-string prefixes', async () => {
    jest.resetModules();
    process.env.PHASE2_AUTHZ_ISOLATED = '1';
    process.env.LOG_LEVEL = 'debug';
    const capture = captureLogs();
    try {
      const jobQueue = require('../../backend/services/jobQueue');
      try {
        await jobQueue.initialize();
      } catch (error) {
        // Redis is intentionally unavailable in this isolated suite.
      }
    } finally {
      capture.restore();
    }
    assertNoSecretPrefixLeak(capture.text(), [SENTINEL_REDIS_URL, SENTINEL_DATABASE_URL]);
    expect(capture.text()).not.toContain(SENTINEL_REDIS_URL.substring(0, 20));
    expect(capture.text()).not.toContain('urlPreview');
  });
});
