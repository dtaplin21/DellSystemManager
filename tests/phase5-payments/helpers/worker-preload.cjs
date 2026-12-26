'use strict';

/**
 * Disposable Redis/Bull stand-ins for the worker Redis-down proof.
 * Real bull/ioredis packages are not installed in this workspace.
 * This preload never contacts production Redis and does not mock jobQueue.
 * dotenv is stubbed so the child cannot open .env or replace the sentinel REDIS_URL.
 */

const fs = require('fs');
const path = require('path');
const Module = require('module');

const SENTINEL_REDIS_URL = 'redis://127.0.0.1:1/phase5_payments_disposable_mock';
const SENTINEL_DATABASE_URL =
  'postgresql://phase5_payments_mock:unused@127.0.0.1:1/phase5_payments_disposable_mock';

const BLOCKED_SECRET_BASENAMES = new Set([
  '.env',
  '.env.local',
  '.env.local.backup',
  '.env.playwright',
]);

function isBlockedSecretPath(filePath) {
  if (!filePath) return false;
  const resolved = path.resolve(String(filePath));
  const base = path.basename(resolved);
  if (BLOCKED_SECRET_BASENAMES.has(base)) return true;
  return (
    resolved.includes(`${path.sep}.grok${path.sep}secrets${path.sep}`) ||
    resolved.endsWith(`${path.sep}.grok${path.sep}secrets`)
  );
}

if (process.env.REDIS_URL !== SENTINEL_REDIS_URL) {
  throw new Error('PHASE5_PAYMENTS_ISOLATION: worker REDIS_URL is not the disposable sentinel');
}
if (process.env.DATABASE_URL !== SENTINEL_DATABASE_URL) {
  throw new Error('PHASE5_PAYMENTS_ISOLATION: worker DATABASE_URL is not the disposable sentinel');
}

const dotenv = require('dotenv');
dotenv.config = function guardedDotenvConfig() {
  return { parsed: {} };
};
dotenv.configDotenv = dotenv.config;

function wrapFsMethod(fsModule, methodName) {
  const original = fsModule[methodName];
  if (typeof original !== 'function' || original.__phase5PaymentsGuarded) {
    return;
  }
  function guarded(...args) {
    if (isBlockedSecretPath(args[0])) {
      throw new Error('PHASE5_PAYMENTS_ISOLATION: refused opening a secret environment or credentials file');
    }
    return original.apply(this, args);
  }
  guarded.__phase5PaymentsGuarded = true;
  fsModule[methodName] = guarded;
}

['readFileSync', 'readFile', 'createReadStream', 'openSync', 'open'].forEach((methodName) => {
  wrapFsMethod(fs, methodName);
});
if (fs.promises) {
  wrapFsMethod(fs.promises, 'readFile');
  wrapFsMethod(fs.promises, 'open');
}

class FakeQueue {
  constructor() {}
  process() {}
  on() {}
  async close() {}
}

class FakeRedis {
  constructor() {
    const error = new Error('Redis connection refused');
    error.code = 'ECONNREFUSED';
    this._error = error;
    this.status = 'end';
  }

  on(event, handler) {
    if (event === 'error') {
      setImmediate(() => handler(this._error));
    }
    return this;
  }

  async connect() {
    throw this._error;
  }

  async ping() {
    throw this._error;
  }

  async quit() {}
}

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'bull') {
    return FakeQueue;
  }
  if (request === 'ioredis') {
    return FakeRedis;
  }
  return originalLoad(request, parent, isMain);
};
