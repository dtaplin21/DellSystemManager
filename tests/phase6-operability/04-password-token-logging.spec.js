'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, readRepoFile } = require('./helpers/source');

const NEXT_AUTH_PATHS = [
  'frontend/src/app/login/page.tsx',
  'frontend/src/app/signup/page.tsx',
  'frontend/src/hooks/use-supabase-auth.ts',
  'frontend/src/app/forgot-password/page.tsx',
  'frontend/src/app/reset-password/page.tsx',
];

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(full);
  }
  return files;
}

function logsPasswordValue(source) {
  return (
    /console\.(log|info|debug|warn|error)\([^)]*password/i.test(source) ||
    /console\.(log|info|debug|warn|error)\([^)]*\{\s*email\s*,\s*password/.test(source)
  );
}

describe('P6-04 already-fixed Next.js login paths do not log passwords', () => {
  test.each(NEXT_AUTH_PATHS)('%s does not log password values', (relativePath) => {
    expect(logsPasswordValue(readRepoFile(relativePath))).toBe(false);
  });

  test('frontend src login and auth modules do not log password values', () => {
    const files = walk(path.join(ROOT, 'frontend/src'));
    const hits = files.filter((file) => logsPasswordValue(fs.readFileSync(file, 'utf8')));
    expect(hits.map((file) => path.relative(ROOT, file))).toEqual([]);
  });
});

describe('P6-04 remaining password and token logging defects', () => {
  test('public/login.html does not log email and password', () => {
    const source = readRepoFile('public/login.html');
    expect(source).not.toMatch(/console\.log\(\s*['"]Login attempt with:['"]\s*,\s*\{\s*email\s*,\s*password\s*\}/);
    expect(logsPasswordValue(source)).toBe(false);
  });

  test('frontend authManager does not log token prefixes', () => {
    const source = readRepoFile('frontend/src/lib/authManager.ts');
    expect(source).not.toMatch(/tokenPreview/);
    expect(source).not.toMatch(/access_token\.substring\(\s*0\s*,\s*20\s*\)/);
    expect(source).not.toMatch(/access_token\?\.substring\(\s*0\s*,\s*20\s*\)/);
  });

  test('frontend apiClient does not log token prefixes or Authorization previews', () => {
    const source = readRepoFile('frontend/src/lib/apiClient.ts');
    expect(source).not.toMatch(/tokenPreview/);
    expect(source).not.toMatch(/authPreview/);
    expect(source).not.toMatch(/substring\(\s*0\s*,\s*20\s*\)/);
  });

  test('frontend auth-debug does not log token prefixes', () => {
    const source = readRepoFile('frontend/src/lib/auth-debug.ts');
    expect(source).not.toMatch(/tokenPreview/);
    expect(source).not.toMatch(/access_token\.substring\(\s*0\s*,\s*20\s*\)/);
  });

  test('QC APP APIClient does not log token prefixes', () => {
    const source = readRepoFile('QC APP/Services/APIClient.swift');
    expect(source).not.toMatch(/token\.prefix\(\s*20\s*\)/);
    expect(source).not.toMatch(/auth token:.*prefix/);
  });

  test('uploadDocument does not log formHeaders that include Authorization', () => {
    const source = readRepoFile('frontend/src/lib/api.ts');
    const start = source.indexOf('export async function uploadDocument');
    const end = source.indexOf('export async function', start + 1);
    const fn = source.slice(start, end === -1 ? undefined : end);
    expect(fn).toMatch(/formHeaders/);
    expect(fn).not.toMatch(/console\.log\(\s*['"]📤 Headers:['"]\s*,\s*formHeaders\s*\)/);
    expect(fn).not.toMatch(/console\.(log|info|debug)\([^)]*formHeaders/);
    expect(fn).not.toMatch(/console\.(log|info|debug)\([^)]*Authorization/);
  });
});
