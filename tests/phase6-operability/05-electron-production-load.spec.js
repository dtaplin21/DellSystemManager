'use strict';

const { readRepoFile } = require('./helpers/source');

const ELECTRON_FILES = [
  'desktop/electron/main.js',
  'desktop/electron/windows/mainWindow.js',
  'desktop/electron/windows/projectWindow.js',
];

function productionBranch(source) {
  const elseIndex = source.search(/}\s*else\s*{/);
  if (elseIndex === -1) return source;
  return source.slice(elseIndex);
}

describe('P6-05 Electron production load target', () => {
  test.each(ELECTRON_FILES)('%s production load target is not the Pages Router path', (relativePath) => {
    const source = readRepoFile(relativePath);
    const production = productionBranch(source);
    expect(production).not.toMatch(/\.next['"]\s*,\s*['"]server['"]\s*,\s*['"]pages['"]/);
    expect(source).not.toMatch(/frontend['"].*\.next.*server.*pages.*index\.html/s);
    expect(production).not.toContain(".next', 'server', 'pages'");
    expect(production).not.toContain('.next/server/pages');
  });

  test('development may still load http://localhost:3000', () => {
    ELECTRON_FILES.forEach((relativePath) => {
      const source = readRepoFile(relativePath);
      expect(source).toMatch(/localhost:3000/);
    });
  });
});
