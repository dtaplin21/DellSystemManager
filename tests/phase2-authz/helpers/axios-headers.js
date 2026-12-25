'use strict';

function headerValue(headers, name) {
  if (!headers || typeof headers !== 'object') {
    return undefined;
  }
  const target = String(name).toLowerCase();
  const match = Object.keys(headers).find((key) => String(key).toLowerCase() === target);
  return match ? headers[match] : undefined;
}

function authorizationFromCall(call) {
  const options = (call && call.options) || {};
  return headerValue(options.headers, 'authorization') || headerValue(call && call.headers, 'authorization');
}

function flaskAxiosCalls(audit) {
  return ((audit && audit.axiosCalls) || []).filter((call) => {
    const url = String((call && call.url) || '');
    return (
      url.includes('/api/ai/') ||
      url.includes('/api/automate-from-form') ||
      url.includes('/analyze') ||
      url.includes('/extract') ||
      url.includes('127.0.0.1:1') ||
      url.includes('localhost:5001')
    );
  });
}

function assertOutboundAuthorization(calls, expectedToken) {
  expect(Array.isArray(calls)).toBe(true);
  expect(calls.length).toBeGreaterThan(0);
  calls.forEach((call) => {
    const authorization = authorizationFromCall(call);
    expect(authorization).toEqual(expect.any(String));
    expect(String(authorization)).toMatch(/^Bearer\s+\S+/);
    if (expectedToken) {
      expect(String(authorization)).toContain(expectedToken);
    }
  });
}

module.exports = {
  headerValue,
  authorizationFromCall,
  flaskAxiosCalls,
  assertOutboundAuthorization,
};
