'use strict';

const { getRuntime } = require('../helpers/mock-boundary');

class OpenAI {
  constructor() {
    this.chat = {
      completions: {
        create: async (payload) => {
          const runtime = getRuntime();
          runtime.state.audit.openaiCalls.push({ payload, at: Date.now() });
          runtime.state.audit.businessOps.push({ op: 'openai.chat', detail: { model: payload && payload.model } });
          return {
            choices: [{ message: { content: 'synthetic-openai-response' } }],
          };
        },
      },
    };
  }
}

module.exports = OpenAI;
