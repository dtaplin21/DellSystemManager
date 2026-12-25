'use strict';

const OWNER_A = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'owner-a@example.test',
  display_name: 'Owner A',
  company: 'Synthetic Customer A',
  subscription: 'basic',
  is_admin: false,
  profile_image_url: null,
  token: 'synthetic-owner-a-token',
};

const OWNER_B = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  email: 'owner-b@example.test',
  display_name: 'Owner B',
  company: 'Synthetic Customer B',
  subscription: 'basic',
  is_admin: false,
  profile_image_url: null,
  token: 'synthetic-owner-b-token',
};

const COLLABORATOR_C = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  email: 'collaborator-c@example.test',
  display_name: 'Collaborator C',
  company: 'Synthetic Customer C',
  subscription: 'basic',
  is_admin: false,
  profile_image_url: null,
  token: 'synthetic-collaborator-c-token',
};

const PROJECT_A_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_B_ID = '22222222-2222-4222-8222-222222222222';
const PANEL_A_ID = 'panel-a-001';
const PANEL_B_ID = 'panel-b-001';
const PATCH_A_ID = 'patch-a-001';
const TEST_A_ID = 'destruct-a-001';
const LAYOUT_A_ID = '33333333-3333-4333-8333-333333333333';
const LAYOUT_B_ID = '44444444-4444-4444-8444-444444444444';
const ASBUILT_A_ID = 'asbuilt-a-001';
const ASBUILT_B_ID = 'asbuilt-b-001';
const FILE_A_ID = 'file-a-001';
const FILE_B_ID = 'file-b-001';
const DOCUMENT_A_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const DOCUMENT_B_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const QC_A_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const QC_B_ID = '99999999-9999-4999-8999-999999999999';
const INVALID_PROJECT_ID = 'not-a-valid-uuid';

const SECRET_MARKERS = [
  'Owner A Project',
  'Owner B Project',
  PANEL_A_ID,
  PANEL_B_ID,
  PATCH_A_ID,
  TEST_A_ID,
  ASBUILT_A_ID,
  ASBUILT_B_ID,
  'secret-layout-a',
  'secret-document-a',
  'secret-qc-a',
];

function panelA() {
  return {
    id: PANEL_A_ID,
    x: 120,
    y: 80,
    width: 22.5,
    height: 100,
    rotation: 0,
    shape: 'rectangle',
    panelNumber: 'A-1',
    rollNumber: 'RA-1',
  };
}

function panelB() {
  return {
    id: PANEL_B_ID,
    x: 40,
    y: 40,
    width: 22.5,
    height: 90,
    rotation: 0,
    shape: 'rectangle',
    panelNumber: 'B-1',
    rollNumber: 'RB-1',
  };
}

function createInitialStore() {
  return {
    users: [
      { ...OWNER_A },
      { ...OWNER_B },
      { ...COLLABORATOR_C },
    ],
    projects: [
      {
        id: PROJECT_A_ID,
        user_id: OWNER_A.id,
        userId: OWNER_A.id,
        name: 'Owner A Project',
        description: 'Synthetic project for owner A',
        location: 'Test Site A',
        status: 'active',
        cardinal_direction: 'north',
        cardinalDirection: 'north',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: PROJECT_B_ID,
        user_id: OWNER_B.id,
        userId: OWNER_B.id,
        name: 'Owner B Project',
        description: 'Synthetic project for owner B',
        location: 'Test Site B',
        status: 'active',
        cardinal_direction: 'south',
        cardinalDirection: 'south',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    layouts: [
      {
        id: LAYOUT_A_ID,
        project_id: PROJECT_A_ID,
        projectId: PROJECT_A_ID,
        panels: [panelA()],
        patches: [{ id: PATCH_A_ID, x: 10, y: 10, radius: 1.5, label: 'secret-layout-a' }],
        destructiveTests: [{ id: TEST_A_ID, x: 12, y: 12, width: 2, height: 2 }],
        destructive_tests: [{ id: TEST_A_ID, x: 12, y: 12, width: 2, height: 2 }],
        width: 4000,
        height: 4000,
        scale: 1,
        cardinal_direction: 'north',
        cardinalDirection: 'north',
        lastUpdated: '2026-01-01T00:00:00.000Z',
        last_updated: '2026-01-01T00:00:00.000Z',
      },
      {
        id: LAYOUT_B_ID,
        project_id: PROJECT_B_ID,
        projectId: PROJECT_B_ID,
        panels: [panelB()],
        patches: [{ id: 'patch-b-001', x: 8, y: 8, radius: 1.5 }],
        destructiveTests: [{ id: 'destruct-b-001', x: 9, y: 9, width: 2, height: 2 }],
        destructive_tests: [{ id: 'destruct-b-001', x: 9, y: 9, width: 2, height: 2 }],
        width: 4000,
        height: 4000,
        scale: 1,
        cardinal_direction: 'south',
        cardinalDirection: 'south',
        lastUpdated: '2026-01-01T00:00:00.000Z',
        last_updated: '2026-01-01T00:00:00.000Z',
      },
    ],
    asbuilt: [
      {
        id: ASBUILT_A_ID,
        project_id: PROJECT_A_ID,
        panel_id: PANEL_A_ID,
        domain: 'panel_placement',
        mapped_data: { note: 'synthetic-asbuilt-a' },
        source_doc_id: FILE_A_ID,
        ai_confidence: 0.91,
        requires_review: false,
      },
      {
        id: ASBUILT_B_ID,
        project_id: PROJECT_B_ID,
        panel_id: PANEL_B_ID,
        domain: 'panel_placement',
        mapped_data: { note: 'synthetic-asbuilt-b' },
        source_doc_id: FILE_B_ID,
        ai_confidence: 0.88,
        requires_review: false,
      },
    ],
    files: [
      {
        id: FILE_A_ID,
        project_id: PROJECT_A_ID,
        filename: 'synthetic-a.xlsx',
        file_name: 'synthetic-a.xlsx',
        uploaded_by: OWNER_A.id,
      },
      {
        id: FILE_B_ID,
        project_id: PROJECT_B_ID,
        filename: 'synthetic-b.xlsx',
        file_name: 'synthetic-b.xlsx',
        uploaded_by: OWNER_B.id,
      },
    ],
    documents: [
      {
        id: DOCUMENT_A_ID,
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        name: 'secret-document-a',
        type: 'pdf',
        size: 128,
        path: '/synthetic/secret-document-a.pdf',
        uploadedAt: '2026-01-01T00:00:00.000Z',
        uploadedBy: OWNER_A.id,
        text: 'Owner A synthetic document',
        textContent: 'Owner A synthetic document',
      },
      {
        id: DOCUMENT_B_ID,
        projectId: PROJECT_B_ID,
        project_id: PROJECT_B_ID,
        name: 'secret-document-b',
        type: 'pdf',
        size: 64,
        path: '/synthetic/secret-document-b.pdf',
        uploadedAt: '2026-01-01T00:00:00.000Z',
        uploadedBy: OWNER_B.id,
        text: 'Owner B synthetic document',
        textContent: 'Owner B synthetic document',
      },
    ],
    qcData: [
      {
        id: QC_A_ID,
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        type: 'destructive',
        panelId: PANEL_A_ID,
        panel_id: PANEL_A_ID,
        date: '2026-01-02T00:00:00.000Z',
        result: 'pass',
        technician: 'secret-qc-a',
        notes: 'secret-qc-a',
        testType: 'destructive',
        testValue: 1,
        testDate: '2026-01-02T00:00:00.000Z',
        operator: 'secret-qc-a',
      },
      {
        id: QC_B_ID,
        projectId: PROJECT_B_ID,
        project_id: PROJECT_B_ID,
        type: 'destructive',
        panelId: PANEL_B_ID,
        panel_id: PANEL_B_ID,
        date: '2026-01-02T00:00:00.000Z',
        result: 'fail',
        technician: 'qc-b',
        notes: 'qc-b',
        testType: 'destructive',
        testValue: 0,
        testDate: '2026-01-02T00:00:00.000Z',
        operator: 'qc-b',
      },
    ],
  };
}

function cloneStore(store) {
  return JSON.parse(JSON.stringify(store));
}

function snapshotStore(store) {
  return JSON.stringify({
    users: store.users,
    projects: store.projects,
    layouts: store.layouts,
    asbuilt: store.asbuilt,
    files: store.files,
    documents: store.documents,
    qcData: store.qcData,
  });
}

module.exports = {
  OWNER_A,
  OWNER_B,
  COLLABORATOR_C,
  PROJECT_A_ID,
  PROJECT_B_ID,
  PANEL_A_ID,
  PANEL_B_ID,
  PATCH_A_ID,
  TEST_A_ID,
  LAYOUT_A_ID,
  ASBUILT_A_ID,
  ASBUILT_B_ID,
  FILE_A_ID,
  FILE_B_ID,
  DOCUMENT_A_ID,
  DOCUMENT_B_ID,
  QC_A_ID,
  QC_B_ID,
  INVALID_PROJECT_ID,
  SECRET_MARKERS,
  panelA,
  panelB,
  createInitialStore,
  cloneStore,
  snapshotStore,
};
