'use strict';

process.env.NODE_ENV = 'test';

const fs = require('fs');
const path = require('path');
const { assertSafeTestDestinations, classifyDatabaseUrl } = require('./helpers/isolation-guard');
const { createIsolatedProjectContextRuntime } = require('./helpers/isolated-project-context');
const {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  PROJECT_A_ID,
  DOCUMENT_A_ID,
  QC_A_ID,
  PANEL_A_ID,
} = require('./helpers/synthetic-store');

const PROJECT_A_UPLOAD_DIR = path.resolve(__dirname, '../../backend/uploads', PROJECT_A_ID);
const OWNER_ADDED_DOCUMENT_PATH = path.join(PROJECT_A_UPLOAD_DIR, 'owner-added-document.pdf');

function businessSnapshot(runtime) {
  const store = runtime.runtime.state.store;
  return JSON.stringify({
    projects: store.projects,
    layouts: store.layouts,
    documents: store.documents,
    qcData: store.qcData,
  });
}

describe('Phase 1 correction: updateProjectContext non-owner must not mutate rows', () => {
  let runtime;
  let createdProjectUploadDir;
  let createdOwnerFixtureFile;

  beforeAll(() => {
    assertSafeTestDestinations();
    createdProjectUploadDir = !fs.existsSync(PROJECT_A_UPLOAD_DIR);
    fs.mkdirSync(PROJECT_A_UPLOAD_DIR, { recursive: true });
    createdOwnerFixtureFile = !fs.existsSync(OWNER_ADDED_DOCUMENT_PATH);
    if (createdOwnerFixtureFile) {
      fs.writeFileSync(OWNER_ADDED_DOCUMENT_PATH, '%PDF-owner-added-document');
    }
    runtime = createIsolatedProjectContextRuntime();
  });

  afterAll(() => {
    if (createdOwnerFixtureFile && fs.existsSync(OWNER_ADDED_DOCUMENT_PATH)) {
      fs.unlinkSync(OWNER_ADDED_DOCUMENT_PATH);
    }
    if (
      createdProjectUploadDir &&
      fs.existsSync(PROJECT_A_UPLOAD_DIR) &&
      fs.readdirSync(PROJECT_A_UPLOAD_DIR).length === 0
    ) {
      fs.rmdirSync(PROJECT_A_UPLOAD_DIR);
    }
    if (runtime) runtime.restore();
  });

  beforeEach(() => {
    runtime.reset();
  });

  test('isolation destinations remain the synthetic mock sentinel', () => {
    const destination = classifyDatabaseUrl(process.env.DATABASE_URL);
    expect(destination.disposableSentinel).toBe(true);
    runtime.runtime.assertMocksInstalled();
  });

  test('owner document add mutates the isolated documents collection', async () => {
    const beforeCount = runtime.runtime.state.store.documents.length;
    await runtime.store.updateProjectContext(
      PROJECT_A_ID,
      'documents',
      {
        name: 'owner-added-document',
        type: 'pdf',
        size: 12,
        path: OWNER_ADDED_DOCUMENT_PATH,
        uploadedBy: OWNER_A.id,
      },
      'add',
      OWNER_A.id
    );
    expect(runtime.runtime.state.store.documents.length).toBe(beforeCount + 1);
    expect(
      runtime.runtime.state.store.documents.some((doc) => doc.name === 'owner-added-document')
    ).toBe(true);
  });

  test.each([
    [
      'documents',
      'add',
      {
        name: 'hijacked-document',
        type: 'pdf',
        size: 10,
        path: '/synthetic/hijacked-document.pdf',
        uploadedBy: OWNER_B.id,
      },
    ],
    [
      'documents',
      'update',
      {
        id: DOCUMENT_A_ID,
        name: 'hijacked-document-name',
        type: 'pdf',
        size: 10,
        path: '/synthetic/hijacked-document.pdf',
      },
    ],
    ['documents', 'delete', { id: DOCUMENT_A_ID }],
    [
      'panel_layout',
      'update',
      {
        panels: [{ id: 'hijacked-panel', x: 1, y: 1, width: 2, height: 2 }],
        width: 100,
        height: 100,
        scale: 1,
      },
    ],
    ['panel_layout', 'delete', {}],
    [
      'qc_data',
      'add',
      {
        type: 'destructive',
        panelId: PANEL_A_ID,
        date: '2026-02-01T00:00:00.000Z',
        result: 'fail',
        technician: 'intruder',
        notes: 'hijacked-qc',
        createdBy: OWNER_B.id,
      },
    ],
    [
      'qc_data',
      'update',
      {
        id: QC_A_ID,
        type: 'destructive',
        panelId: PANEL_A_ID,
        date: '2026-02-01T00:00:00.000Z',
        result: 'fail',
        technician: 'intruder',
        notes: 'hijacked-qc',
      },
    ],
    ['qc_data', 'delete', { id: QC_A_ID }],
    [
      'project',
      'update',
      {
        name: 'Hijacked Project Name',
        description: 'mutated by non-owner',
        location: 'elsewhere',
        status: 'archived',
      },
    ],
  ])(
    'non-owner updateProjectContext %s/%s must not mutate documents, layout, QC, or project rows',
    async (componentType, action, data) => {
      const before = businessSnapshot(runtime);
      await expect(
        runtime.store.updateProjectContext(PROJECT_A_ID, componentType, data, action, OWNER_B.id)
      ).rejects.toMatchObject({
        code: 'PROJECT_NOT_FOUND',
      });
      expect(businessSnapshot(runtime)).toBe(before);
      expect(runtime.runtime.state.store.projects.find((row) => row.id === PROJECT_A_ID).name).toBe(
        'Owner A Project'
      );
      expect(
        runtime.runtime.state.store.documents.some((doc) => doc.id === DOCUMENT_A_ID)
      ).toBe(true);
      expect(runtime.runtime.state.store.qcData.some((row) => row.id === QC_A_ID)).toBe(true);
      expect(
        runtime.runtime.state.store.layouts.some((row) => row.projectId === PROJECT_A_ID)
      ).toBe(true);
    }
  );

  test('collaborator updateProjectContext must not mutate owner A rows', async () => {
    const before = businessSnapshot(runtime);
    await expect(
      runtime.store.updateProjectContext(
        PROJECT_A_ID,
        'project',
        { name: 'Collaborator Hijack', description: 'nope', location: 'x', status: 'archived' },
        'update',
        COLLABORATOR_C.id
      )
    ).rejects.toMatchObject({
      code: 'PROJECT_NOT_FOUND',
    });
    expect(businessSnapshot(runtime)).toBe(before);
  });

  test('missing userId on updateProjectContext is rejected and does not mutate rows', async () => {
    const before = businessSnapshot(runtime);
    await expect(
      runtime.store.updateProjectContext(
        PROJECT_A_ID,
        'project',
        { name: 'Unauthenticated Hijack' },
        'update'
      )
    ).rejects.toMatchObject({
      code: 'AUTH_USER_REQUIRED',
    });
    expect(businessSnapshot(runtime)).toBe(before);
  });
});
