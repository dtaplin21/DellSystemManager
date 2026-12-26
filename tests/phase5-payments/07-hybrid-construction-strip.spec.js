'use strict';

const { readRepoFile } = require('./helpers/source');

describe('P5-07 hybrid AI construction strips x-dev-bypass', () => {
  test('PanelManipulationTool construction pops x-dev-bypass from default headers', () => {
    const source = readRepoFile('ai_service/hybrid_ai_architecture.py');
    expect(source).toMatch(/headers\.pop\("x-dev-bypass", None\)/);
    expect(source).toMatch(/self\.default_headers\.pop\("x-dev-bypass", None\)/);
  });
});
