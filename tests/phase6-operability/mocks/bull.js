'use strict';

class Queue {
  constructor(name, opts) {
    this.name = name;
    this.opts = opts || {};
  }

  process() {}

  on() {
    return this;
  }

  async close() {}

  async add() {
    return { id: 'job_synthetic_phase6' };
  }

  async getJob() {
    return null;
  }

  async getJobs() {
    return [];
  }
}

module.exports = Queue;
