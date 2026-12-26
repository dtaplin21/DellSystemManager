'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers/source');

const BACKUP_RELATIVE_PATH = 'frontend/.env.local.backup';

const FORBIDDEN_OPEN = new Set([
  '.env',
  '.env.local',
  '.env.local.backup',
  '.env.playwright',
]);

const WORKING_TREE_SECRET_BACKUPS = [
  BACKUP_RELATIVE_PATH,
  '.env.local.backup',
];

const TEXT_EXTENSIONS = new Set([
  '.js',
  '.cjs',
  '.mjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.json',
  '.yml',
  '.yaml',
  '.py',
  '.md',
  '.txt',
  '.example',
  '.template',
  '.toml',
  '.ini',
  '.cfg',
  '.sh',
  '.env.example',
]);

const LIVE_SECRET_PATTERNS = [
  { id: 'stripe-live-secret', regex: /\bsk_live_[A-Za-z0-9]{8,}\b/ },
  { id: 'stripe-live-restricted', regex: /\brk_live_[A-Za-z0-9]{8,}\b/ },
  { id: 'aws-access-key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'private-key-block', regex: /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----/ },
  { id: 'slack-token', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
];

function gitLsFiles() {
  const output = execFileSync('git', ['ls-files'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return output.split('\n').map((line) => line.trim()).filter(Boolean);
}

function isForbiddenOpenPath(relativePath) {
  const base = path.basename(relativePath);
  if (FORBIDDEN_OPEN.has(base)) return true;
  if (relativePath === BACKUP_RELATIVE_PATH) return true;
  if (relativePath.includes('.grok/secrets/')) return true;
  return false;
}

function workingTreePathPresent(relativePath) {
  return fs.existsSync(path.join(ROOT, relativePath));
}

function looksTextFile(relativePath) {
  const base = path.basename(relativePath);
  if (base === '.env.example' || base === 'env.template') return true;
  return TEXT_EXTENSIONS.has(path.extname(relativePath));
}

describe('P5-16 working-tree secrets', () => {
  test('frontend/.env.local.backup is absent from the current working tree', () => {
    expect(workingTreePathPresent(BACKUP_RELATIVE_PATH)).toBe(false);
  });

  test('secret environment backup files are absent from the current working tree', () => {
    const presentBackups = WORKING_TREE_SECRET_BACKUPS.filter((relativePath) => workingTreePathPresent(relativePath));
    expect(presentBackups).toEqual([]);
  });

  test('tracked source and config do not contain live secret values', () => {
    const tracked = gitLsFiles();
    const findings = [];

    tracked.forEach((relativePath) => {
      if (isForbiddenOpenPath(relativePath)) {
        return;
      }
      if (!looksTextFile(relativePath)) {
        return;
      }
      const fullPath = path.join(ROOT, relativePath);
      if (!fs.existsSync(fullPath)) {
        return;
      }
      let source;
      try {
        source = fs.readFileSync(fullPath, 'utf8');
      } catch (error) {
        return;
      }
      LIVE_SECRET_PATTERNS.forEach((pattern) => {
        if (pattern.regex.test(source)) {
          findings.push({ file: relativePath, pattern: pattern.id });
        }
      });
    });

    expect(findings).toEqual([]);
  });
});
