'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, readRepoFile } = require('./helpers/source');

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(full);
  }
  return files;
}

describe('P6-09 Phase 5 controls remain', () => {
  test('CORS allowlist remains explicit and is not a wildcard', () => {
    const source = readRepoFile('backend/server.js');
    expect(source).toMatch(/https:\/\/dellsystemmanager\.vercel\.app/);
    expect(source).toMatch(/http:\/\/localhost:3000/);
    expect(source).toMatch(/resolveAllowedOrigins\(\)\.has\(origin\)/);
    expect(source).not.toMatch(/origin:\s*['"]\*['"]/);
    expect(source).toMatch(/return callback\(null, false\)/);
  });

  test('webhook raw body remains registered before the JSON parser skip', () => {
    const source = readRepoFile('backend/server.js');
    const rawIndex = source.indexOf("app.use('/api/payments/webhook', express.raw({ type: 'application/json' }))");
    const skipIndex = source.indexOf("req.originalUrl.startsWith('/api/payments/webhook')");
    expect(rawIndex).toBeGreaterThan(-1);
    expect(skipIndex).toBeGreaterThan(rawIndex);
  });

  test('production auth paths do not honor x-dev-bypass', () => {
    const files = walk(path.join(ROOT, 'frontend/src'));
    const hits = files.filter((file) => fs.readFileSync(file, 'utf8').includes('x-dev-bypass'));
    expect(hits).toEqual([]);
    expect(readRepoFile('backend/middlewares/auth.js')).not.toMatch(/x-dev-bypass/);
  });
});
