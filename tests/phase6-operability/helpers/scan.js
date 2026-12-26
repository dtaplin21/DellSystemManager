'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT } = require('./source');

const SKIP_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  '.next',
  'coverage',
  '__pycache__',
  'dist',
  'build',
]);

const APPLICATION_ROOTS = [
  'frontend/src',
  'backend/routes',
  'backend/services',
  'backend/workers',
  'backend/middlewares',
  'backend/lib',
  'backend/utils',
  'backend/api',
  'desktop',
  'public',
  'QC APP',
  'mobile',
  'ai_service',
];

const SOURCE_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.py', '.html', '.swift', '.plist']);

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) {
    return files;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR_NAMES.has(entry.name)) continue;
    if (entry.name === 'tests' && dir === path.join(ROOT, 'ai_service')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, files);
    } else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      files.push(full);
    }
  }
  return files;
}

function listApplicationSourceFiles() {
  const files = [];
  APPLICATION_ROOTS.forEach((relative) => {
    walk(path.join(ROOT, relative), files);
  });
  return files;
}

function findMatches(pattern) {
  const hits = [];
  listApplicationSourceFiles().forEach((filePath) => {
    const source = fs.readFileSync(filePath, 'utf8');
    if (pattern.test(source)) {
      hits.push(path.relative(ROOT, filePath));
    }
    pattern.lastIndex = 0;
  });
  return hits;
}

module.exports = {
  APPLICATION_ROOTS,
  listApplicationSourceFiles,
  findMatches,
};
