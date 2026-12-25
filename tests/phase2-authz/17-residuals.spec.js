'use strict';

const fs = require('fs');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID, FORM_A_ID } = require('./helpers/synthetic-store');
const { authHeader, rawRequest, buildMultipart } = require('./helpers/http');

const PROJECT_UPLOAD_DIR = path.resolve(__dirname, '../../backend/uploads', PROJECT_A_ID);
const UPLOADS_ROOT = path.resolve(__dirname, '../../backend/uploads');
const BACKEND_ROOT = path.resolve(__dirname, '../../backend');

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((name) => path.join(dir, name));
}

describe('P2-17 Residual SSRF and upload path sanitization', () => {
  let harness;
  let preexistingProjectFiles;

  beforeAll(async () => {
    harness = await createHarness();
    fs.mkdirSync(PROJECT_UPLOAD_DIR, { recursive: true });
    preexistingProjectFiles = new Set(listFiles(PROJECT_UPLOAD_DIR));
  });

  afterAll(async () => {
    listFiles(PROJECT_UPLOAD_DIR).forEach((filePath) => {
      if (!preexistingProjectFiles.has(filePath) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        fs.unlinkSync(filePath);
      }
    });
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('connected-workflow update-context does not fetch req.get(host) and does not forward Authorization to a Host-derived URL', async () => {
    const response = await rawRequest(harness.server, 'POST', `/api/connected-workflow/update-context/${PROJECT_A_ID}`, {
      headers: {
        ...authHeader(OWNER_A.token),
        Host: 'attacker.example.test',
      },
      body: { componentType: 'document', data: { id: 'synthetic' }, action: 'update' },
    });
    const fetchCalls = harness.audit().fetchCalls || [];
    const hostDerived = fetchCalls.filter((call) => String(call.url).includes('attacker.example.test'));
    expect(hostDerived).toEqual([]);
    fetchCalls.forEach((call) => {
      expect(String(call.url)).not.toContain('attacker.example.test');
      const headers = (call.options && call.options.headers) || {};
      const authorization = headers.Authorization || headers.authorization;
      if (String(call.url).includes('/api/connected-workflow/auto-trigger/')) {
        expect(String(call.url)).not.toMatch(/^https?:\/\/attacker\.example\.test/i);
        expect(authorization).toBeUndefined();
      }
    });
    expect(response.status).not.toBe(500);
  });

  test('forms auto-approve must not forward Authorization to req.get(host)', async () => {
    await rawRequest(harness.server, 'POST', `/api/forms/${FORM_A_ID}/auto-approve`, {
      headers: {
        ...authHeader(OWNER_A.token),
        Host: 'attacker.example.test',
      },
      body: { confidence_threshold: 0.1 },
    });
    const axiosCalls = harness.audit().axiosCalls || [];
    const hostForward = axiosCalls.filter((call) => String(call.url).includes('attacker.example.test'));
    expect(hostForward).toEqual([]);
    axiosCalls.forEach((call) => {
      expect(String(call.url)).not.toContain('attacker.example.test');
      const headers = (call.options && call.options.headers) || {};
      const authorization = headers.Authorization || headers.authorization;
      if (authorization) {
        expect(String(call.url)).not.toMatch(/^https?:\/\/attacker\.example\.test/i);
      }
    });
  });

  test('upload filename ../../evil.pdf or names with path separators are sanitized and stored path stays inside the project upload directory', async () => {
    fs.mkdirSync(PROJECT_UPLOAD_DIR, { recursive: true });
    const multipart = buildMultipart([
      {
        name: 'file',
        filename: '../../evil.pdf',
        contentType: 'application/pdf',
        value: '%PDF-evil',
      },
    ]);
    const response = await rawRequest(
      harness.server,
      'POST',
      `/api/connected-workflow/upload-document/${PROJECT_A_ID}`,
      {
        headers: {
          ...authHeader(OWNER_A.token),
          'Content-Type': multipart.contentType,
        },
        rawBody: multipart.body,
      }
    );

    expect(response.body && response.body.error).not.toBe('No file uploaded');

    const storedPath = response.body && response.body.document && response.body.document.path;
    if (storedPath) {
      const resolved = path.resolve(storedPath);
      expect(resolved.startsWith(PROJECT_UPLOAD_DIR + path.sep)).toBe(true);
      expect(resolved.includes(`${path.sep}..${path.sep}`)).toBe(false);
      expect(path.basename(resolved)).not.toContain('..');
      expect(path.basename(resolved)).not.toContain('/');
      expect(path.basename(resolved)).not.toContain('\\');
    } else {
      expect(response.status).toBeGreaterThanOrEqual(400);
    }

    const escapedCandidates = [
      path.resolve(UPLOADS_ROOT, '..', 'evil.pdf'),
      path.resolve(UPLOADS_ROOT, 'evil.pdf'),
      path.resolve(BACKEND_ROOT, 'evil.pdf'),
      path.resolve(BACKEND_ROOT, '..', 'evil.pdf'),
    ];
    escapedCandidates.forEach((candidate) => {
      expect(fs.existsSync(candidate)).toBe(false);
    });

    listFiles(PROJECT_UPLOAD_DIR).forEach((filePath) => {
      const resolved = path.resolve(filePath);
      expect(resolved.startsWith(PROJECT_UPLOAD_DIR + path.sep)).toBe(true);
      expect(path.basename(resolved)).not.toContain('..');
    });
  });
});
