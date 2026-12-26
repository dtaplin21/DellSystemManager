'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

function readSource(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function schemaImportBlock(source) {
  const match = source.match(/const\s*\{([^}]+)\}\s*=\s*require\(['"]\.\.\/db\/schema['"]\)/);
  return match ? match[1] : '';
}

describe('P4-02 QC and AI automation must use panelLayouts', () => {
  test('P4-02 qc-data.js imports and queries panelLayouts, not a panels table', () => {
    const source = readSource('backend/routes/qc-data.js');
    const imported = schemaImportBlock(source);
    expect(imported).toMatch(/\bpanelLayouts\b/);
    expect(imported).not.toMatch(/\bpanels\b/);
    expect(source).not.toMatch(/\.from\(\s*panels\s*\)/);
    expect(source).not.toMatch(/\.update\(\s*panels\s*\)/);
    expect(source).not.toMatch(/\beq\(\s*panels\./);
    expect(source).toMatch(/\.from\(\s*panelLayouts\s*\)/);
    expect(source).toMatch(/\.update\(\s*panelLayouts\s*\)/);
  });

  test('P4-02 ai-automation.js imports and queries panelLayouts, not a panels table', () => {
    const source = readSource('backend/routes/ai-automation.js');
    const imported = schemaImportBlock(source);
    expect(imported).toMatch(/\bpanelLayouts\b/);
    expect(imported).not.toMatch(/\bpanels\b/);
    expect(source).not.toMatch(/\.from\(\s*panels\s*\)/);
    expect(source).not.toMatch(/\.update\(\s*panels\s*\)/);
    expect(source).not.toMatch(/\beq\(\s*panels\./);
    expect(source).toMatch(/\.from\(\s*panelLayouts\s*\)/);
    expect(source).toMatch(/optimize-panels[\s\S]*\.update\(\s*panelLayouts\s*\)/);
  });

  test('P4-02 phase3AILayoutGenerator.js must not import the missing panels table export', () => {
    const source = readSource('backend/services/phase3AILayoutGenerator.js');
    const imported = schemaImportBlock(source);
    expect(imported).not.toMatch(/\bpanels\b/);
  });
});
