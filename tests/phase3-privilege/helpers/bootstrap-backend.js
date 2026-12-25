'use strict';

const path = require('path');
const { installSyntheticEnvironment, assertIsolatedHarness } = require('./isolation-guard');
const { getRuntime } = require('./mock-boundary');
const { request } = require('./http');

async function createHarness() {
  assertIsolatedHarness();
  installSyntheticEnvironment('test');

  const boundary = getRuntime();
  boundary.reset();

  const express = require('express');
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  const root = path.resolve(__dirname, '../../..');
  app.use('/api/documents', require(path.join(root, 'backend/routes/documents')));

  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    res.status(500).json({ message: 'Internal server error', error: err.message });
  });

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  return {
    app,
    server,
    boundary,
    request: (method, urlPath, opts) => request(server, method, urlPath, opts),
    reset() {
      boundary.reset();
    },
    store() {
      return boundary.state.store;
    },
    async close() {
      await new Promise((resolve) => {
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
        const timer = setTimeout(resolve, 1000);
        server.close(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}

module.exports = {
  createHarness,
};
