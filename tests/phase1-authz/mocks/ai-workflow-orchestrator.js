'use strict';

const orchestrator = {
  openai: {
    chat: {
      completions: {
        async create() {
          return {
            choices: [{ message: { content: 'synthetic isolated answer' } }],
          };
        },
      },
    },
  },
  async orchestrateProjectWorkflow(projectId, workflowType) {
    return {
      success: true,
      projectId,
      workflowType,
      isolatedMock: true,
    };
  },
  async runProjectManagementWorkflow() {
    return { isolatedMock: true, status: 'ok' };
  },
  async generateActionItems() {
    return { critical: [], high: [], medium: [], low: [] };
  },
  async checkSpecificationCompliance() {
    return { isolatedMock: true, compliant: true };
  },
};

module.exports = orchestrator;
