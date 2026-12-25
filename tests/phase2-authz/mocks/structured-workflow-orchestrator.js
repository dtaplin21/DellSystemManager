'use strict';

module.exports = {
  async executeWorkflow() {
    return { success: true };
  },
  async runAsbuiltAutomation(options) {
    if (process.env.PHASE2_AUTHZ_REAL_ASBUILT === '1') {
      // Jest cannot reliably load the TypeScript orchestrator. Returning success
      // preserves the production route contract: unvalidated caller paths are
      // accepted and the workflow is started unless the route fails closed.
      return {
        success: true,
        excelPath: options && options.excelPath,
        handwrittenFilePath: options && options.handwrittenFilePath,
      };
    }
    const error = new Error('structured workflow mock: runAsbuiltAutomation is not stubbed');
    error.status = 500;
    throw error;
  },
};
