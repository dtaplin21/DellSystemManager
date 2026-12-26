'use strict';

const fs = require('fs');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID } = require('./helpers/synthetic-store');

const ROOT = path.resolve(__dirname, '../..');

describe('P4-07 getOrCreateLayout regression', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('P4-07 getOrCreateLayout exists and panelLayoutService uses panelLayouts', async () => {
    const serviceSource = fs.readFileSync(path.join(ROOT, 'backend/services/panelLayoutService.js'), 'utf8');
    const panelsRouteSource = fs.readFileSync(path.join(ROOT, 'backend/routes/panels.js'), 'utf8');
    expect(serviceSource).toMatch(/async getOrCreateLayout\s*\(/);
    expect(serviceSource).toMatch(/require\(['"]\.\.\/db\/schema['"]\)/);
    expect(serviceSource).toMatch(/\bpanelLayouts\b/);
    expect(serviceSource).not.toMatch(/const\s*\{\s*panels\s*,/);
    expect(panelsRouteSource).toMatch(/panelLayoutService\.getOrCreateLayout\(/);
    expect(panelsRouteSource).toMatch(/\bpanelLayouts\b/);

    const panelLayoutService = require('../../backend/services/panelLayoutService');
    expect(typeof panelLayoutService.getOrCreateLayout).toBe('function');
    const layout = await panelLayoutService.getOrCreateLayout(PROJECT_A_ID, OWNER_A.id);
    expect(layout).toBeDefined();
    expect(layout.projectId).toBe(PROJECT_A_ID);
    expect(Array.isArray(layout.panels)).toBe(true);
    expect(layout.panels.length).toBeGreaterThan(0);
  });
});
