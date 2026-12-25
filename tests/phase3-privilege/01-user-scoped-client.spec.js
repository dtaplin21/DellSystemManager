'use strict';

const path = require('path');
const { assertIsolatedHarness, SYNTHETIC_ANON_KEY, SYNTHETIC_SERVICE_ROLE_KEY } = require('./helpers/isolation-guard');
const {
  resetRecorder,
  getRecorder,
  lastCreateClientCall,
  clientUsesServiceRole,
} = require('./helpers/supabase-recorder');

const USER_JWT = 'synthetic-owner-a-token';

function loadRealDbHelper() {
  assertIsolatedHarness();
  const dbPath = path.resolve(__dirname, '../../backend/db/index.js');
  delete require.cache[dbPath];
  return require(dbPath);
}

describe('P3-T1/T2 createUserScopedSupabaseClient privilege contract', () => {
  let dbExports;

  beforeAll(() => {
    assertIsolatedHarness();
    resetRecorder();
    dbExports = loadRealDbHelper();
  });

  beforeEach(() => {
    resetRecorder();
  });

  test('P3-T1 user token constructs the client with the anon key and Authorization JWT', () => {
    expect(typeof dbExports.createUserScopedSupabaseClient).toBe('function');
    const client = dbExports.createUserScopedSupabaseClient(USER_JWT);
    const call = lastCreateClientCall();

    expect(client).toBeTruthy();
    expect(client.__phase3Key || (call && call.key)).toBe(SYNTHETIC_ANON_KEY);
    expect(client.__phase3Key || (call && call.key)).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    expect(client.__phase3Authorization || (call && call.authorization)).toBe(`Bearer ${USER_JWT}`);
    expect(clientUsesServiceRole(client)).toBe(false);
    expect(Boolean(client && client.__phase3Anon)).toBe(true);
  });

  test('P3-T2 missing token fails closed and never returns the service-role client', () => {
    const missingValues = [undefined, null, ''];
    missingValues.forEach((token) => {
      let result;
      let thrown = null;
      try {
        result = dbExports.createUserScopedSupabaseClient(token);
      } catch (error) {
        thrown = error;
      }

      if (thrown) {
        expect(thrown).toBeTruthy();
        return;
      }

      expect(result).not.toBe(dbExports.supabase);
      expect(result == null || result.failClosed === true).toBe(true);
      expect(clientUsesServiceRole(result)).toBe(false);
    });
  });

  test('P3-T2 empty token does not construct a privileged fallback client', () => {
    const before = getRecorder().createClientCalls.length;
    let result;
    let thrown = null;
    try {
      result = dbExports.createUserScopedSupabaseClient('');
    } catch (error) {
      thrown = error;
    }
    const afterCalls = getRecorder().createClientCalls.slice(before);
    afterCalls.forEach((call) => {
      expect(call.key).not.toBe(SYNTHETIC_SERVICE_ROLE_KEY);
    });
    if (!thrown) {
      expect(clientUsesServiceRole(result)).toBe(false);
      expect(result).not.toBe(dbExports.supabase);
    }
  });
});
