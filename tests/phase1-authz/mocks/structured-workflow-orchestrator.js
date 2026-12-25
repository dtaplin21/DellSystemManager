'use strict';

module.exports = {
  async runAsbuiltAutomation(payload) {
    return {
      success: true,
      isolatedMock: true,
      projectId: payload && payload.projectId,
    };
  },
};
