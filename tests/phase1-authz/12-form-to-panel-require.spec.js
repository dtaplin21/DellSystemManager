'use strict';

process.env.NODE_ENV = 'test';

const { assertSafeTestDestinations, classifyDatabaseUrl } = require('./helpers/isolation-guard');
const { requireFormToPanelServiceIsolated } = require('./helpers/isolated-asbuilt');

describe('Phase 1 regression: formToPanelService construction', () => {
  let restore;

  afterAll(() => {
    if (typeof restore === 'function') {
      restore();
    }
  });

  test('isolation destinations are the synthetic mock sentinel before requiring formToPanelService', () => {
    assertSafeTestDestinations();
    const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
    expect(destination.disposableSentinel).toBe(true);
    expect(destination.forbidden).toBe(false);
    expect(process.env.SUPABASE_URL).toBe('https://phase1-authz.example.test');
  });

  test('formToPanelService can be constructed/required without TypeError', () => {
    assertSafeTestDestinations();
    const result = requireFormToPanelServiceIsolated();
    restore = result.restore;

    if (result.thrown) {
      expect(result.thrown).not.toBeInstanceOf(TypeError);
      expect(result.thrown.name).not.toBe('TypeError');
      throw result.thrown;
    }

    expect(result.loaded).toBeTruthy();
    expect(typeof result.loaded.syncFormsToPanelLayout).toBe('function');
    expect(typeof result.loaded.generatePanelCreationInstructions).toBe('function');
  });
});
