'use strict';

/**
 * Isolated documents upload harness that loads the real documents route and
 * real complianceOperationsService. Jest moduleNameMapper is not used here.
 */

const fs = require('fs');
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
const { OWNER_A, PROJECT_A_ID } = require('./synthetic-store');

const CALLER_TOKEN = 'caller-forwarded-owner-a-token';

function installModuleHooks(runtime) {
  if (Module.__phase2PlanUploadHooked) {
    return;
  }
  const originalLoad = Module._load;
  Module._load = function hookedLoad(requestName, parent, isMain) {
    const parentFile = (parent && parent.filename) || '';
    if (
      requestName === '../db' ||
      requestName === '../db/index' ||
      requestName === '../../db' ||
      requestName === '../../db/index'
    ) {
      return runtime.dbExports;
    }
    if (requestName === '../lib/supabase-server' || requestName === '../../lib/supabase-server') {
      return runtime.supabaseServerExports;
    }
    if (
      (requestName === './websocket' || requestName === '../services/websocket') &&
      parentFile.includes(`${path.sep}backend${path.sep}`)
    ) {
      return { wsSendToRoom() {}, setupWebSocketServer() {} };
    }
    return originalLoad.apply(this, arguments);
  };
  Module.__phase2PlanUploadHooked = true;
}

function installAxiosRecorder(runtime) {
  const copies = loadAxiosCopies();
  if (copies.every((axios) => axios.__phase2PlanUploadWrapped)) {
    return;
  }
  for (const axios of copies) {
    if (axios.__phase2PlanUploadWrapped) {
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
    axios.__phase2PlanUploadWrapped = true;
  }
}

async function waitFor(predicate, timeoutMs = 2500) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return predicate();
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

  const originalGetUser = runtime.supabaseServerExports.supabase.auth.getUser.bind(
    runtime.supabaseServerExports.supabase.auth
  );
  runtime.supabaseServerExports.supabase.auth.getUser = async (token) => {
    if (token === CALLER_TOKEN) {
      runtime.state.audit.authCalls.push({ token, mode: runtime.state.authMode });
      return {
        data: {
          user: {
            id: OWNER_A.id,
            email: OWNER_A.email,
            user_metadata: { display_name: OWNER_A.display_name, company: OWNER_A.company },
          },
        },
        error: null,
      };
    }
    return originalGetUser(token);
  };

  const express = require('express');
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  const root = path.resolve(__dirname, '../../..');
  app.use('/api/documents', require(path.join(root, 'backend/routes/documents')));
  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    res.status(500).json({ message: 'Internal server error', error: err.message });
  });

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  const form = new FormData();
  form.append('documents', new Blob(['%PDF-site-plan'], { type: 'application/pdf' }), 'site-plan.pdf');
  const upload = await request(server, 'POST', `/api/documents/${PROJECT_A_ID}/upload`, {
    headers: { Authorization: `Bearer ${CALLER_TOKEN}` },
    formData: form,
  });

  const geometryCalls = await waitFor(() => {
    const calls = (runtime.state.audit.axiosCalls || []).filter((call) =>
      String(call.url).includes('/api/ai/extract-plan-geometry')
    );
    return calls.length ? calls : null;
  });

  const uploadedPath =
    upload.body && upload.body.documents && upload.body.documents[0] && upload.body.documents[0].path;
  if (uploadedPath && fs.existsSync(uploadedPath)) {
    fs.unlinkSync(uploadedPath);
  }

  const payload = {
    upload,
    callerToken: CALLER_TOKEN,
    axiosCalls: geometryCalls || runtime.state.audit.axiosCalls || [],
    mappedOwnerToken: OWNER_A.token,
  };

  process.stdout.write(JSON.stringify(payload));
  server.close();
  process.exit(0);
}

main().catch((error) => {
  process.stderr.write(String(error && error.stack ? error.stack : error));
  process.exit(1);
});
