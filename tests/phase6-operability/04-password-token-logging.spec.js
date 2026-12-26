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

const PASSWORD_IDENTIFIER = /\b(password|confirmPassword|confirm-password)\b/i;

function extractConsoleCalls(source) {
  const calls = [];
  const starter = /console\.(log|info|debug|warn|error)\s*\(/gi;
  let match;
  while ((match = starter.exec(source))) {
    const openParen = match.index + match[0].length - 1;
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let escaped = false;
    for (let i = openParen; i < source.length; i += 1) {
      const ch = source[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && (inSingle || inDouble || inTemplate)) {
        escaped = true;
        continue;
      }
      if (!inDouble && !inTemplate && ch === "'") {
        inSingle = !inSingle;
        continue;
      }
      if (!inSingle && !inTemplate && ch === '"') {
        inDouble = !inDouble;
        continue;
      }
      if (!inSingle && !inDouble && ch === '`') {
        inTemplate = !inTemplate;
        continue;
      }
      if (inSingle || inDouble || inTemplate) continue;
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          calls.push(source.slice(match.index, i + 1));
          break;
        }
      }
    }
  }
  return calls;
}

function consoleCallLogsPasswordValue(call) {
  return PASSWORD_IDENTIFIER.test(call);
}

function logsSignupObjectWithPasswordField(source) {
  return extractConsoleCalls(source).some((call) => {
    if (!/Signup with:/i.test(call)) return false;
    return /\{[\s\S]*\bpassword\b[\s\S]*\}/i.test(call);
  });
}

function publicHtmlLogsPasswordValue(source) {
  return (
    logsPasswordValue(source) ||
    logsSignupObjectWithPasswordField(source) ||
    extractConsoleCalls(source).some(consoleCallLogsPasswordValue)
  );
}

function listPublicHtmlFiles() {
  const publicDir = path.join(ROOT, 'public');
  return fs
    .readdirSync(publicDir)
    .filter((name) => name.endsWith('.html'))
    .map((name) => path.join('public', name))
    .sort();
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

  test('public/signup.html does not log password values or a signup object that includes the password field', () => {
    const source = readRepoFile('public/signup.html');
    const passwordConsoleCalls = extractConsoleCalls(source).filter(consoleCallLogsPasswordValue);
    expect(passwordConsoleCalls).toEqual([]);
    expect(logsSignupObjectWithPasswordField(source)).toBe(false);
    expect(source).not.toMatch(
      /console\.log\(\s*['"]Signup with:['"]\s*,\s*\{[\s\S]*\bpassword\b[\s\S]*\}\s*\)/
    );
    expect(logsPasswordValue(source)).toBe(false);
    expect(publicHtmlLogsPasswordValue(source)).toBe(false);
  });

  test('public HTML pages do not console-log password values', () => {
    const hits = listPublicHtmlFiles().filter((relativePath) =>
      publicHtmlLogsPasswordValue(readRepoFile(relativePath))
    );
    expect(hits).toEqual([]);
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
