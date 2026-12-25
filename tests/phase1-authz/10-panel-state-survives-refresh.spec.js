'use strict';

process.env.NODE_ENV = 'test';

const { PROJECT_A_ID, PANEL_A_ID } = require('./helpers/synthetic-store');
const { createFrontendLoader, readFrontendSource } = require('./helpers/frontend-loader');
const { createHookRuntime, flushPromises } = require('./helpers/hook-runtime');
const {
  SYNTHETIC_ACCESS_TOKEN,
  supabaseModuleMocks,
  installSyntheticBrowserSession,
} = require('./helpers/frontend-auth');

function authorizedLayoutResponse() {
  return {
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
  };
}

async function mountPanelHook(fetchImpl) {
  installSyntheticBrowserSession(SYNTHETIC_ACCESS_TOKEN);
  global.fetch = fetchImpl;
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
  const props = {
    projectId: PROJECT_A_ID,
    featureFlags: { ENABLE_DEBUG_LOGGING: false, ENABLE_LOCAL_STORAGE: false },
  };
  let rendered = runtime.render(panelDataModule.usePanelData, props);
  await runtime.runEffects(rendered.effects);
  await flushPromises();
  rendered = runtime.render(panelDataModule.usePanelData, props);
  return { runtime, panelDataModule, props, rendered };
}

describe('Phase 1 coverage 10: panel state survives refresh', () => {
  test('usePanelData source does not reference an undeclared localPositions binding', () => {
    const source = readFrontendSource('hooks/usePanelData.ts');
    const declaresLocalPositions = /\b(const|let|var)\s+localPositions\b/.test(source);
    const usesLocalPositions = /\blocalPositions\b/.test(source);
    expect(usesLocalPositions && !declaresLocalPositions).toBe(false);
  });

  test('successful authorized panel load must not clear panels', async () => {
    const { rendered } = await mountPanelHook(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => authorizedLayoutResponse(),
    }));
    expect(rendered.result.dataState.error).not.toBe('localPositions is not defined');
    expect(rendered.result.dataState.state).toBe('loaded');
    expect(rendered.result.panels).toHaveLength(1);
    expect(rendered.result.panels[0].id).toBe(PANEL_A_ID);
  });

  test('refresh remount keeps authorized panels', async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => authorizedLayoutResponse(),
    });

    const first = await mountPanelHook(fetchImpl);
    expect(first.rendered.result.panels.map((panel) => panel.id)).toContain(PANEL_A_ID);

    const refreshed = await mountPanelHook(fetchImpl);
    expect(refreshed.rendered.result.dataState.state).toBe('loaded');
    expect(refreshed.rendered.result.panels.map((panel) => panel.id)).toContain(PANEL_A_ID);
  });

  test('refreshData keeps authorized panels after a successful reload', async () => {
    const mounted = await mountPanelHook(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => authorizedLayoutResponse(),
    }));
    await mounted.rendered.result.refreshData();
    await flushPromises();
    const rerendered = mounted.runtime.render(mounted.panelDataModule.usePanelData, mounted.props);
    expect(rerendered.result.dataState.state).toBe('loaded');
    expect(rerendered.result.panels.map((panel) => panel.id)).toContain(PANEL_A_ID);
  });

  test('401 during panel refresh must not become placeholder loaded success', async () => {
    const { rendered } = await mountPanelHook(async () => ({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () => ({ message: 'Access denied. No token provided.' }),
    }));
    expect(rendered.result.dataState.state).not.toBe('loaded');
    expect(rendered.result.panels).toEqual([]);
    expect(rendered.result.error || rendered.result.dataState.error).toBeTruthy();
  });
});
