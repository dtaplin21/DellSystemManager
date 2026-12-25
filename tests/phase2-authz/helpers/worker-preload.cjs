'use strict';

const Module = require('module');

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
}

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'bull') {
    return FakeQueue;
  }
  if (request === 'ioredis') {
    return FakeRedis;
  }
  if (request === '../services/jobQueue' || request.endsWith('/services/jobQueue') || request.endsWith('services/jobQueue')) {
    return {
      automationQueue: null,
      async initialize() {
        const error = new Error('Redis connection refused');
        error.code = 'ECONNREFUSED';
        throw error;
      },
    };
  }
  return originalLoad(request, parent, isMain);
};
