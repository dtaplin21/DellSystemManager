'use strict';

class Redis {
  constructor() {
    this.status = 'wait';
  }

  on() {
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

  async quit() {
    this.status = 'end';
  }
}

module.exports = Redis;
