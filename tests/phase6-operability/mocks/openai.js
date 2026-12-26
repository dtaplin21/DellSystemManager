'use strict';

class OpenAI {
  constructor() {
    this.chat = {
      completions: {
        create: async () => ({
          choices: [{ message: { content: 'synthetic-openai-response' } }],
        }),
      },
    };
  }
}

module.exports = OpenAI;
