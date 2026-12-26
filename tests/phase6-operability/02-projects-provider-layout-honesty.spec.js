'use strict';

const { readRepoFile } = require('./helpers/source');

const FABRICATED_LAYOUT =
  /\{\s*panels:\s*['"]\[\]['"]\s*,\s*width:\s*0\s*,\s*height:\s*0\s*,\s*scale:\s*1\s*\}/;
const FABRICATED_LAYOUT_FIELDS =
  /panels:\s*['"]\[\]['"][\s\S]{0,80}width:\s*0[\s\S]{0,40}height:\s*0[\s\S]{0,40}scale:\s*1/;

describe('P6-02 ProjectsProvider layout fetch failure must not invent a layout', () => {
  test('fetchPanelLayout failure is not replaced with a fabricated layout object', () => {
    const source = readRepoFile('frontend/src/contexts/ProjectsProvider.tsx');
    expect(source).toMatch(/fetchPanelLayout/);
    expect(source).not.toMatch(FABRICATED_LAYOUT);
    expect(source).not.toMatch(FABRICATED_LAYOUT_FIELDS);
    expect(source).not.toMatch(
      /panelLayout\s*=\s*\{\s*panels:\s*['"]\[\]['"]\s*,\s*width:\s*0\s*,\s*height:\s*0\s*,\s*scale:\s*1\s*\}/
    );
  });

  test('fetchProjectById and fetchPanelLayout still throw and never return mock success payloads', () => {
    const api = readRepoFile('frontend/src/lib/api.ts');
    const projectFn = api.slice(
      api.indexOf('export async function fetchProjectById'),
      api.indexOf('export async function fetchProjects')
    );
    const layoutFn = api.slice(
      api.indexOf('export async function fetchPanelLayout'),
      api.indexOf('export async function exportPanelLayoutToCAD')
    );
    expect(projectFn).toMatch(/throw error/);
    expect(layoutFn).toMatch(/throw error/);
    expect(projectFn).not.toMatch(/using defaults/);
    expect(layoutFn).not.toMatch(/using defaults/);
    expect(layoutFn).not.toMatch(/panels:\s*'\[\]'/);
  });
});
