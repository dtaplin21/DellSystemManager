'use strict';

let nextId = 1;

class Redis {
  constructor() {
    this.id = nextId;
    nextId += 1;
    this.status = 'wait';
    this._errorHandler = null;
  }

  on(event, handler) {
    if (event === 'error') this._errorHandler = handler;
    return this;
  }

  async connect() {
    if (process.env.PHASE5_REDIS_MODE === 'ready') {
      this.status = 'ready';
      return;
    }
    const error = new Error('Redis connection refused');
    error.code = 'ECONNREFUSED';
    throw error;
  }

  async ping() {
    if (process.env.PHASE5_REDIS_MODE === 'ready') {
      this.status = 'ready';
      return 'PONG';
    }
    const error = new Error('Redis connection refused');
    error.code = 'ECONNREFUSED';
    if (typeof this._errorHandler === 'function') {
      this._errorHandler(error);
    }
    throw error;
  }

  async quit() {
    this.status = 'end';
  }
}

module.exports = Redis;
