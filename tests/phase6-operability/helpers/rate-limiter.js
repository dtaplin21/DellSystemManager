'use strict';

const path = require('path');

function resolveExpressRateLimit() {
  const searchPaths = [
    path.resolve(__dirname, '../../../backend/middlewares'),
    path.resolve(__dirname, '../../../backend'),
    path.resolve(__dirname, '../../..'),
  ];
  return require.resolve('express-rate-limit', { paths: searchPaths });
}

function loadRealRateLimiter() {
  const modulePath = path.resolve(__dirname, '../../../backend/middlewares/rateLimiter.js');
  try {
    resolveExpressRateLimit();
  } catch (error) {
    const wrapped = new Error(
      'PHASE6_RATE_LIMIT: express-rate-limit could not be loaded; real rateLimiter runtime cannot execute. ' +
        error.message
    );
    wrapped.cause = error;
    throw wrapped;
  }

  let loaded;
  try {
    loaded = require(modulePath);
  } catch (error) {
    const wrapped = new Error(
      'PHASE6_RATE_LIMIT: real backend/middlewares/rateLimiter.js failed to load. ' + error.message
    );
    wrapped.cause = error;
    throw wrapped;
  }

  if (!loaded || typeof loaded.generalLimiter !== 'function' || typeof loaded.uploadLimiter !== 'function') {
    throw new Error('PHASE6_RATE_LIMIT: real rateLimiter module did not export limiter middleware');
  }
  if (loaded.generalLimiter.name === 'passthrough' || loaded.uploadLimiter.name === 'passthrough') {
    throw new Error('PHASE6_RATE_LIMIT: passthrough rateLimiter mock is forbidden');
  }
  return loaded;
}

function loadRealServerApp() {
  loadRealRateLimiter();
  const serverPath = path.resolve(__dirname, '../../../backend/server.js');
  try {
    return require(serverPath);
  } catch (error) {
    const wrapped = new Error(
      'PHASE6_RATE_LIMIT: backend/server.js failed to load with the real rateLimiter module. ' + error.message
    );
    wrapped.cause = error;
    throw wrapped;
  }
}

module.exports = {
  loadRealRateLimiter,
  loadRealServerApp,
};
