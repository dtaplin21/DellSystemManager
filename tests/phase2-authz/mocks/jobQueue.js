'use strict';

const { getRuntime } = require('../helpers/mock-boundary');

const jobQueue = {
  automationQueue: {
    async process() {},
    on() {},
    async close() {},
  },
  async initialize() {
    const runtime = getRuntime();
    runtime.state.audit.businessOps.push({ op: 'jobQueue.initialize', detail: {} });
    return this.automationQueue;
  },
  async getJob(jobId) {
    const runtime = getRuntime();
    runtime.state.audit.businessOps.push({ op: 'jobQueue.getJob', detail: { jobId } });
    return null;
  },
  async addAutomationJob(payload) {
    const runtime = getRuntime();
    runtime.state.audit.businessOps.push({ op: 'jobQueue.addAutomationJob', detail: payload });
    runtime.state.audit.mutations.push({ op: 'jobQueue.addAutomationJob', detail: payload });
    const jobId = `retry-${Date.now()}`;
    runtime.state.store.jobs.push({
      job_id: jobId,
      project_id: payload.project_id,
      asbuilt_record_id: payload.asbuilt_record_id,
      status: 'queued',
      progress: 0,
      result: null,
      metadata: payload,
    });
    return { jobId };
  },
};

module.exports = jobQueue;
