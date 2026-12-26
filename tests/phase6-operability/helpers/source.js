'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function repoPath(relativePath) {
  return path.join(ROOT, relativePath);
}

module.exports = {
  ROOT,
  readRepoFile,
  repoPath,
};
