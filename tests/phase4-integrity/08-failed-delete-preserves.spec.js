'use strict';

const fs = require('fs');
const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID, DOCUMENT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const {
  createConfinedFixture,
  cleanupConfinedFixture,
  mergeCreated,
} = require('./helpers/confined-upload');
const { confineDocumentPath } = require('../../backend/utils/projectUploadPath');

describe('P4-08 failed project delete leaves files and rows', () => {
  let harness;
  let created;
  let uploadedPath;
  let documentPath;
  const uploadedContents = 'phase4-owner-a-confined-upload';
  const documentContents = 'phase4-owner-a-confined-document';

  beforeAll(async () => {
    harness = await createHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
    created = { files: [], dirs: [] };

    const uploaded = createConfinedFixture(PROJECT_A_ID, 'p4-08-failed-delete-upload.bin', uploadedContents);
    uploadedPath = uploaded.filePath;
    mergeCreated(created, uploaded.created);

    const document = createConfinedFixture(PROJECT_A_ID, 'p4-08-failed-delete-document.pdf', documentContents);
    documentPath = document.filePath;
    mergeCreated(created, document.created);

    harness.store().uploadedFiles.push({
      id: 'upload-a-001',
      project_id: PROJECT_A_ID,
      projectId: PROJECT_A_ID,
      file_path: uploadedPath,
      filePath: uploadedPath,
    });
    harness.store().qcData.push({
      id: 'qc-a-001',
      projectId: PROJECT_A_ID,
      project_id: PROJECT_A_ID,
      panelId: 'P-A-1',
      result: 'pass',
    });

    const documentRow = harness.store().documents.find((row) => row.id === DOCUMENT_A_ID);
    documentRow.path = documentPath;
  });

  afterEach(() => {
    cleanupConfinedFixture(created);
    created = { files: [], dirs: [] };
  });

  test('P4-08 later SQL delete failure keeps confined uploaded files and project rows', async () => {
    expect(confineDocumentPath(PROJECT_A_ID, uploadedPath)).toBeTruthy();
    expect(confineDocumentPath(PROJECT_A_ID, documentPath)).toBeTruthy();
    expect(fs.existsSync(uploadedPath)).toBe(true);
    expect(fs.existsSync(documentPath)).toBe(true);

    harness.failDeleteTable('qc_data');

    const response = await harness.request('DELETE', `/api/projects/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(fs.existsSync(uploadedPath)).toBe(true);
    expect(fs.readFileSync(uploadedPath, 'utf8')).toBe(uploadedContents);
    expect(fs.existsSync(documentPath)).toBe(true);
    expect(fs.readFileSync(documentPath, 'utf8')).toBe(documentContents);
    expect(harness.store().projects.some((row) => row.id === PROJECT_A_ID)).toBe(true);
    expect(harness.store().layouts.some((row) => row.projectId === PROJECT_A_ID)).toBe(true);
    expect(harness.store().qcData.some((row) => row.projectId === PROJECT_A_ID)).toBe(true);
    expect(harness.store().uploadedFiles.some((row) => row.project_id === PROJECT_A_ID)).toBe(true);
    expect(harness.store().documents.some((row) => row.projectId === PROJECT_A_ID)).toBe(true);
  });
});
