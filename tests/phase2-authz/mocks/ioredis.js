'use strict';

class Redis {
  constructor() {
    const error = new Error('Redis connection refused');
    error.code = 'ECONNREFUSED';
    setTimeout(() => {
      if (typeof this._errorHandler === 'function') {
        this._errorHandler(error);
      }
    }, 0);
  }

  on(event, handler) {
    if (event === 'error') this._errorHandler = handler;
    return this;
  }

  async connect() {
    const error = new Error('Redis connection refused');
    error.code = 'ECONNREFUSED';
    throw error;
  }

  async ping() {
    const error = new Error('Redis connection refused');
    error.code = 'ECONNREFUSED';
    throw error;
  }

  async quit() {}
}

module.exports = Redis;
