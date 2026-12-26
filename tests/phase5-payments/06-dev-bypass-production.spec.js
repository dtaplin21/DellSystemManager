'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, readRepoFile } = require('./helpers/source');

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, files);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

describe('P5-06 production x-dev-bypass regression lock', () => {
  test('production frontend src does not use x-dev-bypass', () => {
    const files = walk(path.join(ROOT, 'frontend/src'));
    const hits = files.filter((file) => fs.readFileSync(file, 'utf8').includes('x-dev-bypass'));
    expect(hits).toEqual([]);
  });

  test('backend auth middleware does not honor x-dev-bypass', () => {
    const source = readRepoFile('backend/middlewares/auth.js');
    expect(source).not.toMatch(/x-dev-bypass/);
  });
});
