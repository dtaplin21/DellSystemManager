'use strict';

/**
 * Isolated compliance harness that loads the real complianceOperationsService
 * and production compliance routes. Jest moduleNameMapper is not used here.
 */

const path = require('path');
const Module = require('module');
const {
  installSyntheticEnvironment,
  assertSafeTestDestinations,
  installPostgresGuard,
  installNetworkGuard,
  loadAxiosCopies,
} = require('./isolation-guard');
const { request } = require('./http');
const {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  PROJECT_B_ID,
  DOCUMENT_A_ID,
  PGM_A_ID,
  TRANSFORM_A_ID,
  OPERATION_A_ID,
} = require('./synthetic-store');

function installModuleHooks(runtime) {
  if (Module.__phase2RealComplianceHooked) {
    return;
  }
  const originalLoad = Module._load;
  Module._load = function hookedLoad(request, parent, isMain) {
    const parentFile = (parent && parent.filename) || '';
    if (
      request === '../db' ||
      request === '../db/index' ||
      request === '../../db' ||
      request === '../../db/index'
    ) {
      return runtime.dbExports;
    }
    if (request === '../lib/supabase-server' || request === '../../lib/supabase-server') {
      return runtime.supabaseServerExports;
    }
    if (
      (request === './websocket' || request === '../services/websocket') &&
      parentFile.includes(`${path.sep}backend${path.sep}`)
    ) {
      return { wsSendToRoom() {}, setupWebSocketServer() {} };
    }
    return originalLoad.apply(this, arguments);
  };
  Module.__phase2RealComplianceHooked = true;
}

function installAxiosRecorder(runtime) {
  const copies = loadAxiosCopies();
  if (copies.every((axios) => axios.__phase2RealComplianceWrapped)) {
    return;
  }
  for (const axios of copies) {
    if (axios.__phase2RealComplianceWrapped) {
      continue;
    }
    axios.post = async (url, payload, options) => {
      runtime.state.audit.axiosCalls.push({ url, payload, options, at: Date.now() });
      runtime.state.audit.flaskCalls.push({ url, payload, options, at: Date.now() });
      return {
        status: 200,
        data: {
          success: true,
          geometry: { marker: 'synthetic-flask-geometry' },
          confidence_score: 0.8,
        },
      };
    };
    axios.__phase2RealComplianceWrapped = true;
  }
}

async function main() {
  process.env.PHASE2_AUTHZ_ISOLATED = '1';
  installSyntheticEnvironment('test');
  assertSafeTestDestinations();
  installPostgresGuard();
  installNetworkGuard();

  const { getRuntime } = require('./mock-boundary');
  const runtime = getRuntime();
  runtime.reset();
  installModuleHooks(runtime);
  installAxiosRecorder(runtime);

  const express = require('express');
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  const root = path.resolve(__dirname, '../../..');
  app.use('/api/compliance', require(path.join(root, 'backend/routes/complianceOperations')));
  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    res.status(500).json({ message: 'Internal server error', error: err.message });
  });

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  const ownerB = { Authorization: `Bearer ${OWNER_B.token}` };
  const ownerA = { Authorization: `Bearer ${OWNER_A.token}` };

  const nestedRegister = await request(server, 'POST', '/api/compliance/register-layout', {
    headers: ownerB,
    body: { projectId: PROJECT_B_ID, planGeometryModelId: PGM_A_ID, method: 'boundary_fit' },
  });
  const nestedScale = await request(server, 'POST', '/api/compliance/validate-scale', {
    headers: ownerB,
    body: { projectId: PROJECT_B_ID, planGeometryModelId: PGM_A_ID, transformId: TRANSFORM_A_ID },
  });
  const nestedApply = await request(server, 'POST', '/api/compliance/apply-transform', {
    headers: ownerB,
    body: { projectId: PROJECT_B_ID, transformId: TRANSFORM_A_ID, scope: 'ALL_ITEMS' },
  });
  const nestedBoundary = await request(server, 'POST', '/api/compliance/validate-boundary', {
    headers: ownerB,
    body: { projectId: PROJECT_B_ID, planGeometryModelId: PGM_A_ID },
  });
  const nestedShapes = await request(server, 'POST', '/api/compliance/validate-shapes', {
    headers: ownerB,
    body: { projectId: PROJECT_B_ID, planGeometryModelId: PGM_A_ID },
  });

  runtime.reset();
  installAxiosRecorder(runtime);
  const geometryExtract = await request(server, 'POST', '/api/compliance/extract-plan-geometry', {
    headers: ownerA,
    body: { projectId: PROJECT_A_ID, documentIds: [DOCUMENT_A_ID] },
  });
  const geometryAxiosCalls = [...runtime.state.audit.axiosCalls];

  const service = require(path.join(root, 'backend/services/complianceOperationsService'));
  runtime.reset();
  let approveError = null;
  let approveResult = null;
  try {
    approveResult = await service.approveOperation(OPERATION_A_ID, OWNER_B.id);
  } catch (error) {
    approveError = { message: error.message, status: error.status || null };
  }
  const operationAfter = runtime.state.store.complianceOperations.find((row) => row.id === OPERATION_A_ID);

  const payload = {
    nestedRegister,
    nestedScale,
    nestedApply,
    nestedBoundary,
    nestedShapes,
    geometryExtract,
    axiosCalls: geometryAxiosCalls,
    approveError,
    approveResult,
    operationAfter,
    layouts: runtime.state.store.layouts,
  };

  process.stdout.write(JSON.stringify(payload));
  server.close();
  process.exit(0);
}

main().catch((error) => {
  process.stderr.write(String(error && error.stack ? error.stack : error));
  process.exit(1);
});
