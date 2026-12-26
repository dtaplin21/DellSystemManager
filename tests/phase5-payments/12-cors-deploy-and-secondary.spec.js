'use strict';

const { readRepoFile } = require('./helpers/source');

describe('P5-12 deploy and secondary-service CORS must not be wildcard', () => {
  test('render.yaml CORS_ORIGIN is not *', () => {
    const source = readRepoFile('render.yaml');
    const match = source.match(/key:\s*CORS_ORIGIN\s*\n\s*value:\s*"([^"]*)"/);
    expect(match).toBeTruthy();
    expect(match[1]).not.toBe('*');
    expect(source).not.toMatch(/CORS_ORIGIN[\s\S]{0,40}value:\s*"\*"/);
  });

  test('backend/api/panel_api.py does not enable wildcard CORS', () => {
    const source = readRepoFile('backend/api/panel_api.py');
    expect(source).not.toMatch(/CORS\(\s*app\s*\)/);
    expect(source).not.toMatch(/origins\s*=\s*["']\*["']/);
    expect(source).not.toMatch(/allow_origins\s*=\s*\[\s*["']\*["']\s*\]/);
  });

  test('backend/panel_layout/main.py does not allow_origins=["*"]', () => {
    const source = readRepoFile('backend/panel_layout/main.py');
    expect(source).not.toMatch(/allow_origins\s*=\s*\[\s*["']\*["']\s*\]/);
  });

  test('backend/routes/ai_enhanced_fastapi.py does not allow_origins=["*"]', () => {
    const source = readRepoFile('backend/routes/ai_enhanced_fastapi.py');
    expect(source).not.toMatch(/allow_origins\s*=\s*\[\s*["']\*["']\s*\]/);
  });
});
