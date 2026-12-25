'use strict';

const { OWNER_A } = require('./synthetic-store');
const { installBrowserGlobals } = require('./hook-runtime');

const SYNTHETIC_ACCESS_TOKEN = OWNER_A.token;

function createSupabaseAuthMock(session) {
  const resolvedSession = session === undefined ? { access_token: SYNTHETIC_ACCESS_TOKEN } : session;
  return {
    getCurrentSession: async () => resolvedSession,
    getSupabaseClient: () => ({
      auth: {
        getSession: async () => ({
          data: { session: resolvedSession },
          error: null,
        }),
      },
    }),
  };
}

function supabaseModuleMocks(session) {
  const mock = createSupabaseAuthMock(session);
  return {
    './supabase': mock,
    '@/lib/supabase': mock,
  };
}

function installSyntheticBrowserSession(token = SYNTHETIC_ACCESS_TOKEN) {
  const localStorage = installBrowserGlobals();
  localStorage.clear();
  if (global.sessionStorage && typeof global.sessionStorage.clear === 'function') {
    global.sessionStorage.clear();
  }
  if (token) {
    localStorage.setItem(
      'sb-phase1-auth-token',
      JSON.stringify({
        access_token: token,
        currentSession: { access_token: token },
      })
    );
  }
  return localStorage;
}

function clearBrowserSession() {
  const localStorage = installBrowserGlobals();
  localStorage.clear();
  if (global.sessionStorage && typeof global.sessionStorage.clear === 'function') {
    global.sessionStorage.clear();
  }
  return localStorage;
}

module.exports = {
  SYNTHETIC_ACCESS_TOKEN,
  createSupabaseAuthMock,
  supabaseModuleMocks,
  installSyntheticBrowserSession,
  clearBrowserSession,
};
