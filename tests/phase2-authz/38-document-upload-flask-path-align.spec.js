'use strict';

const fs = require('fs');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const { runPython } = require('./helpers/python-runner');
const { OWNER_A, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

const UPLOADS_ROOT = path.resolve(__dirname, '../../backend/uploads');
const PROJECT_UPLOAD_DIR = path.join(UPLOADS_ROOT, PROJECT_A_ID);
const LEFTOVER_SECRET = 'secret-shared-root-leftover-document';
const OWNER_UPLOAD_MARKER = '%PDF-owner-a-aligned-upload';

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((name) => path.join(dir, name));
}

function processedCalls(result) {
  return (result.calls || []).filter((call) =>
    ['extract_data', 'analyze_documents', 'analyze_documents_hybrid'].includes(call.op)
  );
}

function assertDeniedWithoutFileRead(result, secret) {
  expect(result.status).toBeGreaterThanOrEqual(400);
  expect([400, 403, 404]).toContain(result.status);
  expect(processedCalls(result)).toEqual([]);
  expect(JSON.stringify(result)).not.toContain(secret);
}

describe('P2-38 Document uploads and Flask reads share an owner-confined project path', () => {
  let harness;
  let leftoverPath;
  let uploadedPath;
  let createdFiles;
  let preexistingRootFiles;
  let preexistingProjectFiles;

  beforeAll(async () => {
    harness = await createHarness();
    fs.mkdirSync(PROJECT_UPLOAD_DIR, { recursive: true });
    preexistingRootFiles = new Set(listFiles(UPLOADS_ROOT).filter((filePath) => fs.statSync(filePath).isFile()));
    preexistingProjectFiles = new Set(listFiles(PROJECT_UPLOAD_DIR));
    leftoverPath = path.join(UPLOADS_ROOT, 'shared-root-leftover-secret.txt');
    fs.writeFileSync(leftoverPath, LEFTOVER_SECRET);
    createdFiles = [leftoverPath];
  });

  afterAll(async () => {
    createdFiles.forEach((filePath) => {
      if (filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        fs.unlinkSync(filePath);
      }
    });
    listFiles(UPLOADS_ROOT)
      .filter((filePath) => fs.existsSync(filePath) && fs.statSync(filePath).isFile())
      .forEach((filePath) => {
        if (!preexistingRootFiles.has(filePath)) fs.unlinkSync(filePath);
      });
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

  test('owner document upload stores under the project directory and Flask owner/foreign confinement holds', async () => {
    const form = new FormData();
    form.append(
      'documents',
      new Blob([OWNER_UPLOAD_MARKER], { type: 'application/pdf' }),
      'owner-aligned.pdf'
    );
    const upload = await harness.request('POST', `/api/documents/${PROJECT_A_ID}/upload`, {
      headers: authHeader(OWNER_A.token),
      formData: form,
    });
    expect(upload.status).toBe(200);
    uploadedPath = upload.body && upload.body.documents && upload.body.documents[0] && upload.body.documents[0].path;
    expect(uploadedPath).toEqual(expect.any(String));
    createdFiles.push(uploadedPath);

    const resolvedUpload = path.resolve(uploadedPath);
    expect(resolvedUpload.startsWith(PROJECT_UPLOAD_DIR + path.sep)).toBe(true);
    expect(fs.existsSync(resolvedUpload)).toBe(true);

    const flask = runPython('flask-align', {
      PHASE2_OWNER_UPLOAD_PATH: resolvedUpload,
      PHASE2_SHARED_ROOT_LEFTOVER_PATH: leftoverPath,
    });

    expect(flask.owner_extract_owner_upload.status).toBe(200);
    expect(processedCalls(flask.owner_extract_owner_upload).length).toBeGreaterThan(0);

    expect(flask.owner_analyze_owner_upload.status).toBe(200);
    expect(processedCalls(flask.owner_analyze_owner_upload).length).toBeGreaterThan(0);

    assertDeniedWithoutFileRead(flask.foreign_extract_owner_upload, OWNER_UPLOAD_MARKER);
    assertDeniedWithoutFileRead(flask.foreign_analyze_owner_upload, OWNER_UPLOAD_MARKER);
    assertDeniedWithoutFileRead(flask.foreign_extract_shared_leftover, LEFTOVER_SECRET);
    assertDeniedWithoutFileRead(flask.owner_extract_shared_leftover_as_project_a, LEFTOVER_SECRET);
  });
});
