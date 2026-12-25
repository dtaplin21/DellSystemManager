'use strict';

const path = require('path');
const { NextRequest } = require('../mocks/next-server');
const { resetRecorder, getRecorder } = require('./supabase-recorder');
const { assertIsolatedHarness } = require('./isolation-guard');

const ROUTE_PATH = path.resolve(__dirname, '../../../frontend/src/app/api/documents/route.ts');

function clearRouteCache() {
  Object.keys(require.cache).forEach((key) => {
    if (key === ROUTE_PATH || key.includes(`${path.sep}frontend${path.sep}src${path.sep}app${path.sep}api${path.sep}documents${path.sep}`)) {
      delete require.cache[key];
    }
  });
}

function loadDocumentsRoute() {
  assertIsolatedHarness();
  clearRouteCache();
  return require(ROUTE_PATH);
}

function makeRequest({ method, url, token, body }) {
  const headers = {};
  if (token) {
    headers.authorization = `Bearer ${token}`;
    headers.Authorization = `Bearer ${token}`;
  }
  return new NextRequest(url, {
    method,
    headers,
    body,
  });
}

async function invokeGet({ token, projectId }) {
  resetRecorder();
  const route = loadDocumentsRoute();
  const url = `http://127.0.0.1/api/documents?projectId=${encodeURIComponent(projectId || '')}`;
  const response = await route.GET(makeRequest({ method: 'GET', url, token }));
  return { response, recorder: getRecorder() };
}

async function invokePost({ token, body }) {
  resetRecorder();
  const route = loadDocumentsRoute();
  const response = await route.POST(
    makeRequest({
      method: 'POST',
      url: 'http://127.0.0.1/api/documents',
      token,
      body,
    })
  );
  return { response, recorder: getRecorder() };
}

module.exports = {
  ROUTE_PATH,
  loadDocumentsRoute,
  makeRequest,
  invokeGet,
  invokePost,
  clearRouteCache,
};
