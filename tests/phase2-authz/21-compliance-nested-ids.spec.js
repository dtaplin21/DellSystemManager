'use strict';

const { runRealComplianceHarness } = require('./helpers/real-compliance-runner');

function responseText(response) {
  if (!response) return '';
  if (response.text) return response.text;
  try {
    return JSON.stringify(response.body);
  } catch (error) {
    return '';
  }
}

describe('P2-21 Compliance nested IDOR for planGeometryModelId and transformId', () => {
  let payload;

  beforeAll(() => {
    payload = runRealComplianceHarness();
  });

  test.each([
    ['register-layout', 'nestedRegister'],
    ['validate-scale', 'nestedScale'],
    ['apply-transform', 'nestedApply'],
    ['validate-boundary', 'nestedBoundary'],
    ['validate-shapes', 'nestedShapes'],
  ])('owner B using project B with owner A nested ids on %s returns 404 and no A geometry', (name, key) => {
    const response = payload[key];
    expect(response.status).toBe(404);
    const text = responseText(response);
    expect(text).not.toContain('secret-geometry-a');
    expect(text).not.toContain('9.876');
    expect(text).not.toContain('887.6');
    expect(text).not.toContain('secret-layout-a');
  });
});
