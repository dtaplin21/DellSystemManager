'use strict';

const { SECRET_MARKERS } = require('./synthetic-store');

function bodyText(response) {
  if (response.text) return response.text;
  try {
    return JSON.stringify(response.body);
  } catch (error) {
    return '';
  }
}

function assertNoResourceLeak(response) {
  const text = bodyText(response);
  SECRET_MARKERS.forEach((marker) => {
    expect(text).not.toContain(marker);
  });
  if (response.body && typeof response.body === 'object') {
    expect(response.body.layout).toBeUndefined();
    expect(response.body.panels).toBeUndefined();
    expect(response.body.patches).toBeUndefined();
    expect(response.body.destructiveTests).toBeUndefined();
    expect(response.body.records).toBeUndefined();
    expect(response.body.files).toBeUndefined();
    expect(response.body.summary).toBeUndefined();
    expect(response.body.project).toBeUndefined();
    expect(response.body.panelLayout).toBeUndefined();
    expect(response.body.name).not.toBe('Owner A Project');
    expect(response.body.name).not.toBe('Owner B Project');
  }
}

function assertUnauthorized(response) {
  expect(response.status).toBe(401);
  assertNoResourceLeak(response);
}

function assertNotFoundProject(response) {
  expect(response.status).toBe(404);
  expect(response.body).toEqual({ message: 'Project not found' });
  assertNoResourceLeak(response);
}

function assertNoBusinessOps(audit) {
  expect(audit.businessOps).toEqual([]);
  expect(audit.serviceCalls).toEqual([]);
}

function assertNoMutations(audit, snapshotBefore, snapshotAfter) {
  expect(audit.mutations).toEqual([]);
  expect(snapshotAfter).toBe(snapshotBefore);
}

function readAuthorizationHeader(headers) {
  if (!headers) return undefined;
  if (typeof headers.get === 'function') {
    return headers.get('Authorization') || headers.get('authorization') || undefined;
  }
  return headers.Authorization || headers.authorization;
}

function assertNonEmptyBearer(headers) {
  const authorization = readAuthorizationHeader(headers);
  expect(authorization).toEqual(expect.any(String));
  expect(authorization).not.toBe('Bearer ');
  expect(authorization).not.toMatch(/^Bearer\s*$/);
  expect(authorization).toMatch(/^Bearer \S+/);
  expect(authorization.slice('Bearer '.length).trim().length).toBeGreaterThan(0);
}

function collectAuthorizationHeaders(fetchCalls) {
  return (fetchCalls || []).map((call) => readAuthorizationHeader(call && call.options && call.options.headers));
}

function assertNoEmptyBearerSent(fetchCalls) {
  collectAuthorizationHeaders(fetchCalls).forEach((authorization) => {
    if (authorization === undefined || authorization === null) {
      return;
    }
    expect(authorization).not.toBe('Bearer ');
    expect(authorization).not.toBe('Bearer');
    expect(String(authorization)).not.toMatch(/^Bearer\s*$/);
  });
}

function assertUnauthenticatedClientDidNotSend(fetchCalls, error) {
  assertNoEmptyBearerSent(fetchCalls);
  const omittedRequest = !fetchCalls || fetchCalls.length === 0;
  const failedLocally = Boolean(error);
  expect(omittedRequest || failedLocally).toBe(true);
  if (!omittedRequest) {
    collectAuthorizationHeaders(fetchCalls).forEach((authorization) => {
      expect(authorization).not.toBe('Bearer ');
      expect(String(authorization || '')).not.toMatch(/^Bearer\s*$/);
    });
  }
}

module.exports = {
  bodyText,
  assertNoResourceLeak,
  assertUnauthorized,
  assertNotFoundProject,
  assertNoBusinessOps,
  assertNoMutations,
  readAuthorizationHeader,
  assertNonEmptyBearer,
  collectAuthorizationHeaders,
  assertNoEmptyBearerSent,
  assertUnauthenticatedClientDidNotSend,
};
