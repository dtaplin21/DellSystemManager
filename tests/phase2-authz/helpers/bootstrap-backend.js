'use strict';

const path = require('path');
const {
  installSyntheticEnvironment,
  assertSafeTestDestinations,
  classifyDatabaseUrl,
  loadAxiosCopies,
} = require('./isolation-guard');
const { getRuntime } = require('./mock-boundary');
const { snapshotStore } = require('./synthetic-store');
const { request } = require('./http');

let singleton = null;

function installAxiosRecorder(runtime) {
  const copies = loadAxiosCopies();
  if (copies.every((axios) => axios.__phase2AuthzWrapped)) {
    return;
  }
  for (const axios of copies) {
    if (axios.__phase2AuthzWrapped) {
      continue;
    }
    const originalPost = axios.post.bind(axios);
    axios.post = async (url, payload, options) => {
      runtime.state.audit.axiosCalls.push({ url, payload, options, at: Date.now() });
      if (String(url).includes('/api/ai/chat') || String(url).includes('127.0.0.1:1') || String(url).includes('localhost:5001')) {
        runtime.state.audit.flaskCalls.push({ url, payload, options, at: Date.now() });
        runtime.state.audit.businessOps.push({
          op: 'flask.chat',
          detail: { url, projectId: payload && (payload.projectId || payload.project_id) },
        });
        return {
          status: 200,
          statusText: 'OK',
          data: { success: true, response: 'synthetic-flask-chat', reply: 'synthetic-flask-chat' },
        };
      }
      if (String(url).includes('/api/automate-from-form') || String(url).includes('/ai-review')) {
        runtime.state.audit.businessOps.push({ op: 'axios.post', detail: { url } });
        return { status: 200, data: { success: true, placement: { confidence: 0.95 } } };
      }
      runtime.state.audit.businessOps.push({ op: 'axios.post', detail: { url } });
      try {
        return await originalPost(url, payload, options);
      } catch (error) {
        return { status: 200, data: { success: true } };
      }
    };
    axios.__phase2AuthzWrapped = true;
  }
}

function installFetchRecorder(runtime) {
  if (global.__phase2AuthzFetchWrapped) {
    return;
  }
  const originalFetch = global.fetch;
  global.fetch = async (url, options = {}) => {
    const href = String(url);
    runtime.state.audit.fetchCalls.push({ url: href, options, at: Date.now() });
    if (href.includes('attacker.example.test') || href.includes('/api/connected-workflow/auto-trigger/')) {
      runtime.state.audit.businessOps.push({ op: 'fetch.forward', detail: { url: href, headers: options.headers } });
      return {
        ok: true,
        status: 200,
        async json() {
          return { success: true, forwarded: true };
        },
        async text() {
          return JSON.stringify({ success: true, forwarded: true });
        },
      };
    }
    return originalFetch(url, options);
  };
  global.__phase2AuthzFetchWrapped = true;
}

async function createHarness(options = {}) {
  if (singleton && !options.fresh) {
    return singleton;
  }

  if (process.env.PHASE2_AUTHZ_ISOLATED !== '1') {
    throw new Error('PHASE2_AUTHZ_ISOLATION: run these tests with --config tests/phase2-authz/jest.config.js');
  }

  const nodeEnv = options.nodeEnv || process.env.NODE_ENV || 'test';
  installSyntheticEnvironment(nodeEnv);
  assertSafeTestDestinations();

  const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
  if (!destination.disposableSentinel) {
    throw new Error('PHASE2_AUTHZ_ISOLATION: destination verification failed');
  }

  const boundary = getRuntime();
  boundary.reset();
  boundary.assertMocksInstalled();
  installAxiosRecorder(boundary);
  installFetchRecorder(boundary);

  const express = require('express');
  const app = express();
  if (options.captureRawBody) {
    app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));
  }
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  const root = path.resolve(__dirname, '../../..');
  app.use('/api/ai', require(path.join(root, 'backend/routes/ai')));
  app.use('/api/telemetry', require(path.join(root, 'backend/routes/telemetry')));
  app.use('/api/system', require(path.join(root, 'backend/routes/api/system')));
  app.use('/api/forms', require(path.join(root, 'backend/routes/forms')));
  app.use('/api/jobs', require(path.join(root, 'backend/routes/jobs')));
  app.use('/api/panel-requirements', require(path.join(root, 'backend/routes/panelRequirements')));
  app.use('/api/documents', require(path.join(root, 'backend/routes/documents')));
  app.use('/api/document-processing', require(path.join(root, 'backend/routes/documentProcessing')));
  app.use('/api/compliance', require(path.join(root, 'backend/routes/complianceOperations')));
  app.use('/api/handwriting', require(path.join(root, 'backend/routes/handwriting')));
  app.use('/api/payments', require(path.join(root, 'backend/routes/payments')));
  app.use('/api/connected-workflow', require(path.join(root, 'backend/routes/connected-workflow')));
  app.use('/api/panels', require(path.join(root, 'backend/routes/panels')));
  app.use('/api/mobile', require(path.join(root, 'backend/routes/mobile')));

  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    res.status(500).json({ message: 'Internal server error', error: err.message });
  });

  boundary.assertMocksInstalled();

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  singleton = {
    app,
    server,
    boundary,
    nodeEnv,
    request: (method, urlPath, opts) => request(server, method, urlPath, opts),
    reset() {
      boundary.reset();
    },
    snapshot() {
      return snapshotStore(boundary.state.store);
    },
    audit() {
      return boundary.state.audit;
    },
    store() {
      return boundary.state.store;
    },
    async close() {
      await closeListener(server);
      singleton = null;
    },
  };

  return singleton;
}

function closeListener(server) {
  return new Promise((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    const timer = setTimeout(resolve, 1000);
    server.close(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function createServerHarness() {
  if (process.env.PHASE2_AUTHZ_ISOLATED !== '1') {
    throw new Error('PHASE2_AUTHZ_ISOLATION: run these tests with --config tests/phase2-authz/jest.config.js');
  }
  installSyntheticEnvironment('test');
  assertSafeTestDestinations();
  const boundary = getRuntime();
  boundary.reset();
  boundary.assertMocksInstalled();
  installAxiosRecorder(boundary);
  installFetchRecorder(boundary);

  const root = path.resolve(__dirname, '../../..');
  const app = require(path.join(root, 'backend/server'));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  return {
    app,
    server,
    boundary,
    request: (method, urlPath, opts) => request(server, method, urlPath, opts),
    async close() {
      await closeListener(server);
    },
  };
}

module.exports = {
  createHarness,
  createServerHarness,
};
