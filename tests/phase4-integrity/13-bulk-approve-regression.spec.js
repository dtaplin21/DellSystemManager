'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

function extractBulkApprove(source) {
  const start = source.indexOf('async bulkApprove(');
  expect(start).toBeGreaterThan(-1);
  const nextMethod = source.indexOf('async bulkReject(', start + 1);
  return source.slice(start, nextMethod === -1 ? undefined : nextMethod);
}

describe('P4-13 bulkApprove regression', () => {
  test('P4-13 bulkApprove fetches records before setImmediate and does not query a released client', () => {
    const source = fs.readFileSync(path.join(ROOT, 'backend/services/formReviewService.js'), 'utf8');
    const method = extractBulkApprove(source);
    const fetchIndex = method.search(/SELECT \* FROM asbuilt_records/);
    const immediateIndex = method.indexOf('setImmediate');
    const releaseIndex = method.lastIndexOf('client.release()');

    expect(fetchIndex).toBeGreaterThan(-1);
    expect(immediateIndex).toBeGreaterThan(-1);
    expect(fetchIndex).toBeLessThan(immediateIndex);
    expect(releaseIndex).toBeGreaterThan(immediateIndex);

    const immediateBody = method.slice(immediateIndex, releaseIndex);
    expect(immediateBody).not.toMatch(/client\.query\s*\(/);
    expect(immediateBody).toMatch(/rowsForAutomation/);
  });
});
