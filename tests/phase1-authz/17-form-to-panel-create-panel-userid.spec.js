'use strict';

process.env.NODE_ENV = 'test';

const path = require('path');
const { assertSafeTestDestinations, classifyDatabaseUrl } = require('./helpers/isolation-guard');
const {
  requireFormToPanelServiceIsolated,
  restoreForbiddenPostgresPool,
} = require('./helpers/isolated-asbuilt');
const { OWNER_A, PROJECT_A_ID } = require('./helpers/synthetic-store');

const PANEL_LAYOUT_PATH = path.resolve(__dirname, '../../backend/services/panelLayoutService.js');
const FORM_TO_PANEL_PATH = path.resolve(__dirname, '../../backend/services/formToPanelService.js');

function clearModule(modulePath) {
  try {
    delete require.cache[require.resolve(modulePath)];
  } catch (error) {
    // Module was never loaded.
  }
}

describe('Phase 1 correction: formToPanelService createPanel is invoked with userId', () => {
  let restore;
  let originalCreatePanel;
  let panelLayoutService;

  afterAll(() => {
    if (panelLayoutService && originalCreatePanel) {
      panelLayoutService.createPanel = originalCreatePanel;
    }
    if (typeof restore === 'function') {
      restore();
    } else {
      restoreForbiddenPostgresPool();
    }
  });

  test('isolation destinations are the synthetic mock sentinel', () => {
    assertSafeTestDestinations();
    const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
    expect(destination.disposableSentinel).toBe(true);
    expect(destination.forbidden).toBe(false);
  });

  test('createPanelsFromInstructions invokes panelLayoutService.createPanel with userId', async () => {
    assertSafeTestDestinations();
    const loaded = requireFormToPanelServiceIsolated();
    restore = loaded.restore;
    if (loaded.thrown) {
      throw loaded.thrown;
    }

    panelLayoutService = require(PANEL_LAYOUT_PATH);
    originalCreatePanel = panelLayoutService.createPanel.bind(panelLayoutService);
    const calls = [];
    panelLayoutService.createPanel = async (projectId, panelData, userId) => {
      calls.push({ projectId, panelData, userId });
      return { id: 'spy-panel', projectId, userId };
    };

    clearModule(FORM_TO_PANEL_PATH);
    const formToPanelService = require(FORM_TO_PANEL_PATH);
    formToPanelService.panelLayoutService = panelLayoutService;

    const results = await formToPanelService.createPanelsFromInstructions(
      PROJECT_A_ID,
      {
        panels: [
          {
            panelNumber: 'A-99',
            date: '2026-01-03',
            location: 'synthetic',
            rollNumber: 'RA-99',
            shape: 'rectangle',
            width: 20,
            height: 40,
            material: 'HDPE',
            thickness: 60,
            notes: 'isolated',
            sourceRecordId: 'asbuilt-a-001',
            sourceType: 'form',
            metadata: { formType: 'panel_placement' },
          },
        ],
        repairs: [],
        seaming: [],
        errors: [],
      },
      OWNER_A.id
    );

    expect(results.errors).toEqual([]);
    expect(results.panelsCreated).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].projectId).toBe(PROJECT_A_ID);
    expect(calls[0].userId).toBe(OWNER_A.id);
    expect(calls[0].userId).toEqual(expect.any(String));
    expect(calls[0].userId.trim().length).toBeGreaterThan(0);
  });

  test('createPanelsFromInstructions rejects missing userId and does not call createPanel', async () => {
    assertSafeTestDestinations();
    panelLayoutService = require(PANEL_LAYOUT_PATH);
    if (!originalCreatePanel) {
      originalCreatePanel = panelLayoutService.createPanel.bind(panelLayoutService);
    }
    const calls = [];
    panelLayoutService.createPanel = async (projectId, panelData, userId) => {
      calls.push({ projectId, panelData, userId });
      return { id: 'spy-panel' };
    };

    clearModule(FORM_TO_PANEL_PATH);
    const formToPanelService = require(FORM_TO_PANEL_PATH);
    formToPanelService.panelLayoutService = panelLayoutService;

    await expect(
      formToPanelService.createPanelsFromInstructions(PROJECT_A_ID, {
        panels: [{ panelNumber: 'A-100', sourceRecordId: 'asbuilt-a-001', metadata: {} }],
        repairs: [],
        seaming: [],
      })
    ).rejects.toMatchObject({
      code: 'AUTH_USER_REQUIRED',
    });
    expect(calls).toEqual([]);
  });
});
