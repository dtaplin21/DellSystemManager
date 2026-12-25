'use strict';

const {
  PROJECT_A_ID,
  PANEL_A_ID,
  PATCH_A_ID,
  TEST_A_ID,
  panelA,
} = require('./synthetic-store');

const READ_ROUTES = [
  { name: 'project detail', method: 'GET', path: (id) => `/api/projects/${id}` },
  { name: 'project ssr detail', method: 'GET', path: (id) => `/api/projects/ssr/${id}` },
  { name: 'panel-layout get-layout', method: 'GET', path: (id) => `/api/panel-layout/get-layout/${id}` },
  { name: 'panel-layout ssr-layout', method: 'GET', path: (id) => `/api/panel-layout/ssr-layout/${id}` },
  { name: 'panels layout', method: 'GET', path: (id) => `/api/panels/layout/${id}` },
  { name: 'panels debug', method: 'GET', path: (id) => `/api/panels/debug/${id}` },
  { name: 'patches list', method: 'GET', path: (id) => `/api/panels/${id}/patches` },
  { name: 'destructive tests list', method: 'GET', path: (id) => `/api/panels/${id}/destructive-tests` },
  { name: 'cardinal direction read', method: 'GET', path: (id) => `/api/panels/layout/${id}/cardinal-direction` },
  { name: 'as-built project records', method: 'GET', path: (id) => `/api/asbuilt/${id}` },
  { name: 'as-built summary', method: 'GET', path: (id) => `/api/asbuilt/${id}/summary` },
  { name: 'as-built files', method: 'GET', path: (id) => `/api/asbuilt/${id}/files` },
  { name: 'as-built panel records', method: 'GET', path: (id) => `/api/asbuilt/${id}/${PANEL_A_ID}` },
];

const MUTATE_ROUTES = [
  {
    name: 'panels layout patch',
    method: 'PATCH',
    path: (id) => `/api/panels/layout/${id}`,
    body: { panels: [{ ...panelA(), x: 200 }] },
  },
  {
    name: 'panel-layout create-panel',
    method: 'POST',
    path: () => '/api/panel-layout/create-panel',
    body: (id) => ({
      projectId: id,
      panelData: { id: 'panel-new-001', x: 10, y: 10, width: 20, height: 40 },
    }),
  },
  {
    name: 'panel-layout move-panel',
    method: 'POST',
    path: () => '/api/panel-layout/move-panel',
    body: (id) => ({
      projectId: id,
      panelId: PANEL_A_ID,
      newPosition: { x: 15, y: 25, rotation: 0 },
    }),
  },
  {
    name: 'panel-layout delete-panel',
    method: 'DELETE',
    path: () => '/api/panel-layout/delete-panel',
    body: (id) => ({ projectId: id, panelId: PANEL_A_ID }),
  },
  {
    name: 'create patch',
    method: 'POST',
    path: (id) => `/api/panels/${id}/patches`,
    body: { x: 30, y: 30, radius: 1.5 },
  },
  {
    name: 'update patch',
    method: 'PUT',
    path: (id) => `/api/panels/${id}/patches/${PATCH_A_ID}`,
    body: { x: 31, y: 32 },
  },
  {
    name: 'delete patch',
    method: 'DELETE',
    path: (id) => `/api/panels/${id}/patches/${PATCH_A_ID}`,
  },
  {
    name: 'create destructive test',
    method: 'POST',
    path: (id) => `/api/panels/${id}/destructive-tests`,
    body: { x: 18, y: 18, width: 2, height: 2 },
  },
  {
    name: 'update destructive test',
    method: 'PUT',
    path: (id) => `/api/panels/${id}/destructive-tests/${TEST_A_ID}`,
    body: { x: 19, y: 19 },
  },
  {
    name: 'delete destructive test',
    method: 'DELETE',
    path: (id) => `/api/panels/${id}/destructive-tests/${TEST_A_ID}`,
  },
  {
    name: 'cardinal direction update',
    method: 'PUT',
    path: (id) => `/api/panels/layout/${id}/cardinal-direction`,
    body: { cardinalDirection: 'east' },
  },
];

function resolveBody(route, projectId) {
  if (!route.body) return undefined;
  return typeof route.body === 'function' ? route.body(projectId) : route.body;
}

module.exports = {
  READ_ROUTES,
  MUTATE_ROUTES,
  resolveBody,
  PROJECT_A_ID,
};
