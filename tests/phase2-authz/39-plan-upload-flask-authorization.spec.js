'use strict';

const { runPlanUploadAuthzHarness } = require('./helpers/plan-upload-authz-runner');
const { authorizationFromCall } = require('./helpers/axios-headers');

describe('P2-39 Plan-document upload forwards caller Authorization to Flask', () => {
  test('plan upload produces an outbound Flask request carrying the caller token', () => {
    const payload = runPlanUploadAuthzHarness();
    expect(payload.upload && payload.upload.status).toBe(200);

    const calls = (payload.axiosCalls || []).filter((call) =>
      String(call.url).includes('/api/ai/extract-plan-geometry')
    );
    expect(calls.length).toBeGreaterThan(0);

    calls.forEach((call) => {
      const authorization = String(authorizationFromCall(call) || '');
      expect(authorization).toMatch(/^Bearer\s+\S+/);
      expect(authorization).toContain(payload.callerToken);
      expect(authorization).not.toContain('isolated-flask-outbound');
      expect(authorization).not.toBe(`Bearer ${payload.mappedOwnerToken}`);
    });
  });
});
