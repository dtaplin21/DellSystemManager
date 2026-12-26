'use strict';

const { readRepoFile } = require('./helpers/source');
const { createFrontendLoader } = require('./helpers/frontend-loader');
const { SYNTHETIC_ACCESS_TOKEN } = require('./helpers/isolation-guard');

const FABRICATED_PROJECT_MARKERS = ['mock-project', 'Mock Project', 'fabricated'];
const FABRICATED_LAYOUT = { panels: '[]', width: 0, height: 0, scale: 1 };

function loadApiModule() {
  const loader = createFrontendLoader({
    './supabase': {
      getCurrentSession: async () => ({ access_token: SYNTHETIC_ACCESS_TOKEN }),
      getSupabaseClient: () => ({
        auth: {
          getSession: async () => ({ data: { session: { access_token: SYNTHETIC_ACCESS_TOKEN } }, error: null }),
        },
      }),
    },
    './config': {
      backend: { baseUrl: 'http://127.0.0.1:9', timeout: 1000 },
      frontend: { baseUrl: 'http://127.0.0.1:9' },
    },
  });
  return loader.loadFile('lib/api.ts');
}

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('P6-01 already-fixed client honesty locks', () => {
  test('fetchProjectById source throws on non-OK and does not return a fabricated project', () => {
    const source = readRepoFile('frontend/src/lib/api.ts');
    const start = source.indexOf('export async function fetchProjectById');
    const end = source.indexOf('export async function fetchProjects');
    const fn = source.slice(start, end);
    expect(start).toBeGreaterThan(-1);
    expect(fn).toMatch(/if\s*\(\s*!response\.ok\s*\)/);
    expect(fn).toMatch(/throw error/);
    expect(fn).not.toMatch(/return\s*\{\s*id:/);
    FABRICATED_PROJECT_MARKERS.forEach((marker) => {
      expect(fn).not.toContain(marker);
    });
  });

  test('fetchPanelLayout source throws on non-OK and does not return a fabricated layout', () => {
    const source = readRepoFile('frontend/src/lib/api.ts');
    const start = source.indexOf('export async function fetchPanelLayout');
    const end = source.indexOf('export async function exportPanelLayoutToCAD');
    const fn = source.slice(start, end);
    expect(start).toBeGreaterThan(-1);
    expect(fn).toMatch(/if\s*\(\s*!response\.ok\s*\)/);
    expect(fn).toMatch(/throw error/);
    expect(fn).not.toMatch(/panels:\s*'\[\]'/);
    expect(fn).not.toMatch(/width:\s*0,\s*height:\s*0,\s*scale:\s*1/);
  });

  test('fetchProjectById runtime throws on 404 and never returns a mock success payload', async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => jsonResponse(404, { message: 'Project not found' });
    try {
      const api = loadApiModule();
      await expect(api.fetchProjectById('66666666-6666-4666-8666-666666666666')).rejects.toThrow(/Project not found|Failed to fetch project/);
      let returned;
      try {
        returned = await api.fetchProjectById('66666666-6666-4666-8666-666666666666');
      } catch (error) {
        returned = undefined;
      }
      expect(returned).toBeUndefined();
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('fetchPanelLayout runtime throws on 500 and never returns a fabricated layout', async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => jsonResponse(500, { message: 'layout unavailable' });
    try {
      const api = loadApiModule();
      await expect(api.fetchPanelLayout('66666666-6666-4666-8666-666666666666')).rejects.toThrow(
        /layout unavailable|Failed to fetch panel layout/
      );
      let returned;
      try {
        returned = await api.fetchPanelLayout('66666666-6666-4666-8666-666666666666');
      } catch (error) {
        returned = undefined;
      }
      expect(returned).toBeUndefined();
      expect(returned).not.toEqual(FABRICATED_LAYOUT);
    } finally {
      global.fetch = originalFetch;
    }
  });

  test('fetchProjectById runtime returns the backend payload on OK', async () => {
    const originalFetch = global.fetch;
    const payload = { id: '66666666-6666-4666-8666-666666666666', name: 'Owner A Project' };
    global.fetch = async () => jsonResponse(200, payload);
    try {
      const api = loadApiModule();
      await expect(api.fetchProjectById(payload.id)).resolves.toEqual(payload);
    } finally {
      global.fetch = originalFetch;
    }
  });
});
