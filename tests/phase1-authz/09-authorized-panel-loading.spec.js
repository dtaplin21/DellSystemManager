'use strict';

process.env.NODE_ENV = 'test';

const { createHarness } = require('./helpers/bootstrap-backend');
const { authHeader } = require('./helpers/http');
const { OWNER_A, PROJECT_A_ID, PANEL_A_ID } = require('./helpers/synthetic-store');
const { createFrontendLoader, readFrontendSource } = require('./helpers/frontend-loader');
const { createHookRuntime, flushPromises } = require('./helpers/hook-runtime');
const {
  SYNTHETIC_ACCESS_TOKEN,
  supabaseModuleMocks,
  installSyntheticBrowserSession,
  clearBrowserSession,
} = require('./helpers/frontend-auth');
const {
  assertNonEmptyBearer,
  assertUnauthenticatedClientDidNotSend,
} = require('./helpers/assertions');

describe('Phase 1 coverage 9: authorized panel loading', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness({ nodeEnv: 'test' });
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('authorized owner panel layout load returns own panels', async () => {
    const response = await harness.request('GET', `/api/panels/layout/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(response.status).toBe(200);
    const panels = response.body.panels || (response.body.layout && response.body.layout.panels);
    expect(Array.isArray(panels)).toBe(true);
    expect(panels.some((panel) => panel.id === PANEL_A_ID)).toBe(true);
  });

  test('authorized owner can load panel-page as-built reads', async () => {
    const records = await harness.request('GET', `/api/asbuilt/${PROJECT_A_ID}/${PANEL_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    const summary = await harness.request('GET', `/api/asbuilt/${PROJECT_A_ID}/summary`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(records.status).toBe(200);
    expect(summary.status).toBe(200);
    expect(records.body.records[0].panel_id).toBe(PANEL_A_ID);
  });

  test('safe-api source requires Authorization and does not substitute x-dev-bypass', () => {
    const source = readFrontendSource('lib/safe-api.ts');
    expect(source).toMatch(/Authorization/);
    expect(source).not.toMatch(/x-dev-bypass/);
  });

  test('usePanelData live fetch sends Authorization and does not call a public layout URL without auth', () => {
    const source = readFrontendSource('hooks/usePanelData.ts');
    expect(source).toMatch(/Authorization/);
    expect(source).not.toMatch(/ssr-layout\/\$\{projectId\}`\)/);
  });

  test('safe-api runtime requests send Authorization and never x-dev-bypass', async () => {
    const fetchCalls = [];
    const originalFetch = global.fetch;
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    installSyntheticBrowserSession(SYNTHETIC_ACCESS_TOKEN);
    global.window.location = { hostname: 'localhost' };
    global.fetch = async (url, options = {}) => {
      fetchCalls.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, records: [] }),
      };
    };

    try {
      const loader = createFrontendLoader({
        './api': {
          makeAuthenticatedRequest: async () => ({
            ok: true,
            json: async () => ({ success: true, record: {} }),
          }),
        },
        ...supabaseModuleMocks({ access_token: SYNTHETIC_ACCESS_TOKEN }),
      });
      const safeApiModule = loader.loadFile('lib/safe-api.ts');
      await safeApiModule.safeAPI.getPanelRecords(PROJECT_A_ID, PANEL_A_ID);
      expect(fetchCalls.length).toBeGreaterThan(0);
      const headers = fetchCalls[0].options.headers || {};
      assertNonEmptyBearer(headers);
      expect(headers.Authorization || headers.authorization).toBe(`Bearer ${SYNTHETIC_ACCESS_TOKEN}`);
      expect(headers['x-dev-bypass']).toBeUndefined();
    } finally {
      global.fetch = originalFetch;
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  test('401 and 404 as-built failures must not become placeholder success', async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Access denied. No token provided.' }),
    });

    try {
      const loader = createFrontendLoader({
        './api': {
          makeAuthenticatedRequest: async () => ({
            ok: false,
            status: 401,
            json: async () => ({ message: 'Access denied. No token provided.' }),
          }),
        },
        ...supabaseModuleMocks({ access_token: SYNTHETIC_ACCESS_TOKEN }),
      });
      const safeApiModule = loader.loadFile('lib/safe-api.ts');
      await expect(safeApiModule.safeAPI.getAsbuiltSafe(PROJECT_A_ID, PANEL_A_ID)).rejects.toBeTruthy();
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('successful authorized panel load keeps returned panels in hook state', async () => {
    installSyntheticBrowserSession(SYNTHETIC_ACCESS_TOKEN);
    const fetchCalls = [];
    global.fetch = async (url, options = {}) => {
      fetchCalls.push({ url: String(url), options });
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          success: true,
          layout: {
            id: 'layout-a',
            projectId: PROJECT_A_ID,
            panels: [
              {
                id: PANEL_A_ID,
                x: 120,
                y: 80,
                width: 22.5,
                height: 100,
                width_feet: 22.5,
                height_feet: 100,
                rotation: 0,
                shape: 'rectangle',
              },
            ],
          },
        }),
      };
    };

    const runtime = createHookRuntime();
    const loader = createFrontendLoader({
      react: runtime.React,
      '@/lib/apiClient': { apiClient: { request: async () => ({}) } },
      '@/lib/authManager': {
        authManager: {
          onAuthStateChange: () => () => {},
          getAuthState: async () => ({ isAuthenticated: true, error: null }),
        },
      },
      '@/lib/localStorage-cleanup': {
        cleanupStalePanelIdsSilent: async () => ({ removed: 0, kept: 0, errors: [] }),
      },
      ...supabaseModuleMocks({ access_token: SYNTHETIC_ACCESS_TOKEN }),
    });

    const panelDataModule = loader.loadFile('hooks/usePanelData.ts');
    let rendered = runtime.render(panelDataModule.usePanelData, {
      projectId: PROJECT_A_ID,
      featureFlags: { ENABLE_DEBUG_LOGGING: false, ENABLE_LOCAL_STORAGE: false },
    });
    await runtime.runEffects(rendered.effects);
    await flushPromises();
    rendered = runtime.render(panelDataModule.usePanelData, {
      projectId: PROJECT_A_ID,
      featureFlags: { ENABLE_DEBUG_LOGGING: false, ENABLE_LOCAL_STORAGE: false },
    });

    expect(fetchCalls.length).toBeGreaterThan(0);
    const headers = fetchCalls[0].options.headers || {};
    assertNonEmptyBearer(headers);
    expect(headers.Authorization || headers.authorization).toBe(`Bearer ${SYNTHETIC_ACCESS_TOKEN}`);
    expect(rendered.result.dataState.state).toBe('loaded');
    expect(rendered.result.panels.map((panel) => panel.id)).toContain(PANEL_A_ID);
  });

  test('safe-api with no session or token must not send Bearer with an empty token', async () => {
    const fetchCalls = [];
    const originalFetch = global.fetch;
    clearBrowserSession();
    global.fetch = async (url, options = {}) => {
      fetchCalls.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, records: [] }),
      };
    };

    let thrown = null;
    let invoked = false;
    try {
      const loader = createFrontendLoader({
        './api': {
          makeAuthenticatedRequest: async () => {
            throw new Error('No authentication token found. Please log in.');
          },
        },
        ...supabaseModuleMocks(null),
      });
      const safeApiModule = loader.loadFile('lib/safe-api.ts');
      expect(typeof safeApiModule.safeAPI.getPanelRecords).toBe('function');
      invoked = true;
      await safeApiModule.safeAPI.getPanelRecords(PROJECT_A_ID, PANEL_A_ID);
    } catch (error) {
      thrown = error;
    } finally {
      global.fetch = originalFetch;
    }

    expect(invoked).toBe(true);
    assertUnauthenticatedClientDidNotSend(fetchCalls, thrown);
  });

  test('usePanelData with no session or token must not send Bearer with an empty token', async () => {
    clearBrowserSession();
    const fetchCalls = [];
    global.fetch = async (url, options = {}) => {
      fetchCalls.push({ url: String(url), options });
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          success: true,
          layout: { id: 'layout-a', projectId: PROJECT_A_ID, panels: [] },
        }),
      };
    };

    const runtime = createHookRuntime();
    const loader = createFrontendLoader({
      react: runtime.React,
      '@/lib/apiClient': { apiClient: { request: async () => ({}) } },
      '@/lib/authManager': {
        authManager: {
          onAuthStateChange: () => () => {},
          getAuthState: async () => ({ isAuthenticated: false, error: 'No session' }),
        },
      },
      '@/lib/localStorage-cleanup': {
        cleanupStalePanelIdsSilent: async () => ({ removed: 0, kept: 0, errors: [] }),
      },
      ...supabaseModuleMocks(null),
    });

    const panelDataModule = loader.loadFile('hooks/usePanelData.ts');
    expect(typeof panelDataModule.usePanelData).toBe('function');

    let thrown = null;
    try {
      const rendered = runtime.render(panelDataModule.usePanelData, {
        projectId: PROJECT_A_ID,
        featureFlags: { ENABLE_DEBUG_LOGGING: false, ENABLE_LOCAL_STORAGE: false },
      });
      await runtime.runEffects(rendered.effects);
      await flushPromises();
    } catch (error) {
      thrown = error;
    }

    assertUnauthenticatedClientDidNotSend(fetchCalls, thrown);
  });

  test('getRequiredAuthHeaders with no session or token must not return Bearer with an empty token', async () => {
    clearBrowserSession();
    const loader = createFrontendLoader({
      ...supabaseModuleMocks(null),
    });
    const apiModule = loader.loadFile('lib/api.ts');
    expect(typeof apiModule.getRequiredAuthHeaders).toBe('function');

    let thrown = null;
    let headers = null;
    try {
      headers = await apiModule.getRequiredAuthHeaders();
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeTruthy();
    if (headers) {
      expect(headers.Authorization).not.toBe('Bearer ');
      expect(String(headers.Authorization || '')).not.toMatch(/^Bearer\s*$/);
    }
  });
});
