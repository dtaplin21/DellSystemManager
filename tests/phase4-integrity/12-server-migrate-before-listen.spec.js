'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

function extractStartServer(source) {
  const start = source.indexOf('async function startServer()');
  expect(start).toBeGreaterThan(-1);
  return source.slice(start);
}

describe('P4-12 server migrates before listen and exits on migration failure', () => {
  test('P4-12 startServer applies migrations before app.listen', () => {
    const source = fs.readFileSync(path.join(ROOT, 'backend/server.js'), 'utf8');
    const startServer = extractStartServer(source);
    const listenIndex = startServer.indexOf('app.listen');
    const migrateIndex = startServer.indexOf('applyMigrations');
    expect(migrateIndex).toBeGreaterThan(-1);
    expect(listenIndex).toBeGreaterThan(-1);
    expect(migrateIndex).toBeLessThan(listenIndex);
  });

  test('P4-12 startServer exits when database connection or migrations fail', () => {
    const source = fs.readFileSync(path.join(ROOT, 'backend/server.js'), 'utf8');
    const startServer = extractStartServer(source);
    const catchIndex = startServer.indexOf('catch (dbError)');
    expect(catchIndex).toBeGreaterThan(-1);
    const outerCatchIndex = startServer.indexOf('} catch (error)', catchIndex);
    expect(outerCatchIndex).toBeGreaterThan(catchIndex);
    const catchBlock = startServer.slice(catchIndex, outerCatchIndex);
    expect(catchBlock).toMatch(/process\.exit\s*\(\s*1\s*\)/);
  });
});
