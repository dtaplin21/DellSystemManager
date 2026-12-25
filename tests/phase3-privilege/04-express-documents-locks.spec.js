'use strict';

const fs = require('fs');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, OWNER_B, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertIsolatedHarness } = require('./helpers/isolation-guard');

const UPLOADS_ROOT = path.resolve(__dirname, '../../backend/uploads');
const PROJECT_A_DIR = path.join(UPLOADS_ROOT, PROJECT_A_ID);
const UPLOAD_NAME = 'phase3-owner-a-lock.txt';

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((name) => path.join(dir, name));
}

describe('P3-T7/T8 Express documents ownership locks', () => {
  let harness;
  let preexistingProjectFiles;
  let createdProjectDir = false;

  beforeAll(async () => {
    assertIsolatedHarness();
    harness = await createHarness();
    createdProjectDir = !fs.existsSync(PROJECT_A_DIR);
    fs.mkdirSync(PROJECT_A_DIR, { recursive: true });
    preexistingProjectFiles = new Set(listFiles(PROJECT_A_DIR));
  });

  afterAll(async () => {
    listFiles(PROJECT_A_DIR).forEach((filePath) => {
      if (!preexistingProjectFiles.has(filePath) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        fs.unlinkSync(filePath);
      }
    });
    if (createdProjectDir && fs.existsSync(PROJECT_A_DIR) && listFiles(PROJECT_A_DIR).length === 0) {
      fs.rmdirSync(PROJECT_A_DIR);
    }
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('P3-T7 owner A upload then GET returns owner A files', async () => {
    const form = new FormData();
    form.append('documents', new Blob(['phase3 owner A lock file'], { type: 'text/plain' }), UPLOAD_NAME);

    const upload = await harness.request('POST', `/api/documents/${PROJECT_A_ID}/upload`, {
      headers: authHeader(OWNER_A.token),
      formData: form,
    });
    expect(upload.status).toBe(200);
    expect(JSON.stringify(upload.body || {})).toContain(UPLOAD_NAME);

    const list = await harness.request('GET', `/api/documents/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(list.status).toBe(200);
    const names = (Array.isArray(list.body) ? list.body : []).map((document) => document.name);
    expect(names).toContain(UPLOAD_NAME);
    expect(names).toContain('secret-document-a');
    expect(JSON.stringify(list.body)).not.toContain('secret-document-b');
  });

  test('P3-T7 uploadedBy is stored as owner A user id', async () => {
    const form = new FormData();
    form.append('documents', new Blob(['phase3 owner A uploadedBy lock'], { type: 'text/plain' }), UPLOAD_NAME);

    const upload = await harness.request('POST', `/api/documents/${PROJECT_A_ID}/upload`, {
      headers: authHeader(OWNER_A.token),
      formData: form,
    });
    expect(upload.status).toBe(200);

    const stored = harness.store().documents.find((document) => document.name === UPLOAD_NAME);
    expect(stored).toBeTruthy();
    expect(stored.uploadedBy || stored.uploaded_by).toBe(OWNER_A.id);
  });

  test('P3-T8 owner B GET /api/documents/:projectA is 404', async () => {
    const response = await harness.request('GET', `/api/documents/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_B.token),
    });
    expect(response.status).toBe(404);
    expect(response.body).toEqual(expect.objectContaining({ message: 'Project not found' }));
    expect(response.text).not.toContain('secret-document-a');
  });
});
