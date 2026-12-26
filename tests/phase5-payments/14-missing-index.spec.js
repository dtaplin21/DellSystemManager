'use strict';

const fs = require('fs');
const { readRepoFile, repoPath } = require('./helpers/source');

describe('P5-14 referenced application entry file must exist', () => {
  test('root index.js exists, or package.json main and .replit no longer require missing index.js', () => {
    const pkg = JSON.parse(readRepoFile('package.json'));
    const replit = readRepoFile('.replit');
    const rootIndexExists = fs.existsSync(repoPath('index.js'));
    const packageRequiresIndex = pkg.main === 'index.js';
    const replitRequiresIndex = /node index\.js/.test(replit);

    if (packageRequiresIndex || replitRequiresIndex) {
      expect(rootIndexExists).toBe(true);
    } else {
      expect(packageRequiresIndex).toBe(false);
      expect(replitRequiresIndex).toBe(false);
    }

    expect(fs.existsSync(repoPath('backend/db/index.js'))).toBe(true);
    expect(pkg.main).not.toBe('backend/db/index.js');
  });
});
