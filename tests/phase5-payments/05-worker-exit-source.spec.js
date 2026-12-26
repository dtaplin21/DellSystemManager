'use strict';

const { readRepoFile } = require('./helpers/source');

describe('P5-05 worker fail-closed source regression lock', () => {
  test('start-worker.js exits 1 after Redis retries are exhausted', () => {
    const source = readRepoFile('backend/workers/start-worker.js');
    expect(source).toMatch(/REDIS_INIT_MAX_ATTEMPTS\s*=\s*4/);
    expect(source).toMatch(/process\.exit\(1\)/);
    expect(source).toMatch(/Redis is required and unavailable after retries/);
    const catchBlock = source.slice(source.lastIndexOf('} catch (error)'));
    expect(catchBlock).toMatch(/process\.exit\(1\)/);
    expect(catchBlock).not.toMatch(/process\.exit\(0\)/);
  });
});
