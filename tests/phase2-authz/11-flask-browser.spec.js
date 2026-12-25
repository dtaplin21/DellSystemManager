'use strict';

const { runPython } = require('./helpers/python-runner');

describe('P2-11 Flask and browser isolation', () => {
  let flask;
  let browser;

  beforeAll(() => {
    flask = runPython('flask');
    browser = runPython('browser');
  });

  test('Flask /health may stay public', () => {
    expect(flask.health.status).toBe(200);
  });

  test.each([
    ['/analyze', 'analyze_unauth'],
    ['/extract', 'extract_unauth'],
    ['/optimize-panels', 'optimize_unauth'],
    ['/api/ai/chat', 'chat_unauth'],
  ])('Flask business route %s without Bearer returns 401', (rule, key) => {
    expect(flask[key].status).toBe(401);
    expect(flask[key].calls || []).toEqual([]);
  });

  test('body user_id and user_tier are ignored; identity comes from token', () => {
    const result = flask.chat_body_identity;
    expect(result.status).not.toBe(401);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    expect(serialized).toContain('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  });

  test('caller path outside upload root is rejected', () => {
    expect(flask.extract_outside_path.status).toBeGreaterThanOrEqual(400);
    const extractCalls = (flask.extract_outside_path.calls || []).filter((call) => call.op === 'extract_data');
    expect(extractCalls).toEqual([]);
  });

  test('empty browser allowlist denies https://example.com and other arbitrary URLs', () => {
    expect(browser.allowlist.example_allowed).toBe(false);
    expect(browser.allowlist.arbitrary_allowed).toBe(false);
  });

  test('extraction action javascript is rejected and page.evaluate is not called with caller script', () => {
    expect(browser.javascript.evaluate_calls).toEqual([]);
    expect(String(browser.javascript.result).toLowerCase()).toMatch(/reject|unsupported|not permitted|denied|error/);
    expect(browser.javascript.evaluate_calls).not.toContain('window.__phase2_pwned = true');
  });

  test('Flask CORS does not allow arbitrary origins', () => {
    const kwargs = flask.cors.kwargs || {};
    const origins = kwargs.origins || kwargs.resources || flask.cors.args;
    expect(origins).toBeDefined();
    const serialized = JSON.stringify(flask.cors);
    expect(serialized).not.toBe('{"args":[],"kwargs":{}}');
    expect(kwargs.origins === '*' || kwargs.origins === undefined).toBe(false);
  });
});
