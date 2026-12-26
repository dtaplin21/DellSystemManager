'use strict';

class Queue {
  constructor(name, opts) {
    this.name = name;
    this.opts = opts || {};
    this.createdClients = {};
    this.createClientCalls = [];
    if (this.opts && typeof this.opts.createClient === 'function') {
      ['client', 'subscriber', 'bclient'].forEach((type) => {
        const client = this.opts.createClient(type);
        this.createClientCalls.push({ type, client });
        this.createdClients[type] = client;
      });
    }
    Queue.lastInstance = this;
  }

  process() {}

  on() {
    return this;
  }

  async close() {}

  async add() {
    return { id: 'job_synthetic_phase5' };
  }

  async getJob() {
    return null;
  }

  async getJobs() {
    return [];
  }
}

module.exports = Queue;
