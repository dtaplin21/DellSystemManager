'use strict';

const OWNER_A = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'owner-a@example.test',
  display_name: 'Owner A',
  displayName: 'Owner A',
  company: 'Synthetic Customer A',
  subscription: 'premium',
  is_admin: false,
  isAdmin: false,
  profile_image_url: null,
  token: 'synthetic-owner-a-token',
};

const OWNER_B = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  email: 'owner-b@example.test',
  display_name: 'Owner B',
  displayName: 'Owner B',
  company: 'Synthetic Customer B',
  subscription: 'premium',
  is_admin: false,
  isAdmin: false,
  profile_image_url: null,
  token: 'synthetic-owner-b-token',
};

const PROJECT_A_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_B_ID = '22222222-2222-4222-8222-222222222222';
const LAYOUT_A_ID = '33333333-3333-4333-8333-333333333333';
const LAYOUT_B_ID = '44444444-4444-4444-8444-444444444444';
const DOCUMENT_A_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const PANEL_A_LABEL = 'P-A-1';
const PANEL_B_LABEL = 'P-B-1';

function panelA() {
  return {
    id: PANEL_A_LABEL,
    label: PANEL_A_LABEL,
    panelNumber: PANEL_A_LABEL,
    rollNumber: 'RA-1',
    x: 120,
    y: 80,
    width: 10,
    height: 10,
    rotation: 0,
    shape: 'rectangle',
  };
}

function panelALarge() {
  return {
    id: 'P-A-2',
    label: 'P-A-2',
    panelNumber: 'P-A-2',
    rollNumber: 'RA-2',
    x: 200,
    y: 200,
    width: 50,
    height: 20,
    rotation: 0,
    shape: 'rectangle',
  };
}

function panelB() {
  return {
    id: PANEL_B_LABEL,
    label: PANEL_B_LABEL,
    panelNumber: PANEL_B_LABEL,
    rollNumber: 'RB-1',
    x: 40,
    y: 40,
    width: 12,
    height: 12,
    rotation: 0,
    shape: 'rectangle',
  };
}

function createInitialStore() {
  return {
    users: [{ ...OWNER_A }, { ...OWNER_B }],
    projects: [
      {
        id: PROJECT_A_ID,
        user_id: OWNER_A.id,
        userId: OWNER_A.id,
        name: 'Owner A Project',
        description: 'Synthetic project for owner A',
        location: 'Test Site A',
        status: 'active',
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
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    layouts: [
      {
        id: LAYOUT_A_ID,
        project_id: PROJECT_A_ID,
        projectId: PROJECT_A_ID,
        panels: [panelA(), panelALarge()],
        patches: [],
        destructiveTests: [],
        destructive_tests: [],
        width: 4000,
        height: 4000,
        scale: 1,
        lastUpdated: '2026-01-01T00:00:00.000Z',
        last_updated: '2026-01-01T00:00:00.000Z',
      },
      {
        id: LAYOUT_B_ID,
        project_id: PROJECT_B_ID,
        projectId: PROJECT_B_ID,
        panels: [panelB()],
        patches: [],
        destructiveTests: [],
        destructive_tests: [],
        width: 4000,
        height: 4000,
        scale: 1,
        lastUpdated: '2026-01-01T00:00:00.000Z',
        last_updated: '2026-01-01T00:00:00.000Z',
      },
    ],
    documents: [
      {
        id: DOCUMENT_A_ID,
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        name: 'owner-a-doc.pdf',
        type: 'application/pdf',
        size: 32,
        path: '/tmp/phase4-unused-document.pdf',
        uploadedAt: '2026-01-01T00:00:00.000Z',
        uploadedBy: OWNER_A.id,
      },
    ],
    qcData: [],
    uploadedFiles: [],
    fileMetadata: [],
    forms: [],
    jobs: [],
  };
}

function cloneStore(store) {
  return JSON.parse(JSON.stringify(store));
}

module.exports = {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  PROJECT_B_ID,
  LAYOUT_A_ID,
  LAYOUT_B_ID,
  DOCUMENT_A_ID,
  PANEL_A_LABEL,
  PANEL_B_LABEL,
  panelA,
  panelALarge,
  panelB,
  createInitialStore,
  cloneStore,
};
