'use strict';

const { readRepoFile } = require('./helpers/source');

describe('P5-15 x-dev-bypass leftovers must be removed from helpers and hybrid outbound headers', () => {
  test('backend/scripts/test-import.js does not send x-dev-bypass', () => {
    const source = readRepoFile('backend/scripts/test-import.js');
    expect(source).not.toMatch(/x-dev-bypass/);
  });

  test('ai_service panel manipulation test does not expect x-dev-bypass', () => {
    const source = readRepoFile('ai_service/tests/test_panel_manipulation_tool.py');
    expect(source).not.toMatch(/x-dev-bypass/);
  });

  test('hybrid AI _request strips x-dev-bypass after merging caller headers', () => {
    const source = readRepoFile('ai_service/hybrid_ai_architecture.py');
    const requestFn = source.slice(source.indexOf('def _request('), source.indexOf('def _request(') + 1800);
    expect(requestFn).toMatch(/combined_headers\.update\(headers\)/);
    const afterMerge = requestFn.slice(requestFn.indexOf('combined_headers.update(headers)'));
    expect(afterMerge).toMatch(/combined_headers\.pop\(["']x-dev-bypass["']/);
  });
});
