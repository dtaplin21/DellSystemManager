'use strict';

const OWNER_A = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'owner-a@example.test',
  display_name: 'Owner A',
  displayName: 'Owner A',
  company: 'Synthetic Customer A',
  subscription: 'basic',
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
  subscription: 'basic',
  is_admin: false,
  isAdmin: false,
  profile_image_url: null,
  token: 'synthetic-owner-b-token',
};

const PROJECT_A_ID = '66666666-6666-4666-8666-666666666666';
const PROJECT_B_ID = '77777777-7777-4777-8777-777777777777';
const DOCUMENT_A_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddd6a1';
const DOCUMENT_B_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeee6b1';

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
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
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
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    documents: [
      {
        id: DOCUMENT_A_ID,
        projectId: PROJECT_A_ID,
        project_id: PROJECT_A_ID,
        name: 'secret-document-a.txt',
        type: 'text/plain',
        size: 32,
        path: '/synthetic/secret-document-a.txt',
        uploadedAt: '2026-01-01T00:00:00.000Z',
        uploaded_at: '2026-01-01T00:00:00.000Z',
        uploadedBy: OWNER_A.id,
        uploaded_by: OWNER_A.id,
        text: 'Owner A synthetic document',
        textContent: 'Owner A synthetic document',
        text_content: 'Owner A synthetic document',
      },
      {
        id: DOCUMENT_B_ID,
        projectId: PROJECT_B_ID,
        project_id: PROJECT_B_ID,
        name: 'secret-document-b.txt',
        type: 'text/plain',
        size: 32,
        path: '/synthetic/secret-document-b.txt',
        uploadedAt: '2026-01-01T00:00:00.000Z',
        uploaded_at: '2026-01-01T00:00:00.000Z',
        uploadedBy: OWNER_B.id,
        uploaded_by: OWNER_B.id,
        text: 'Owner B synthetic document',
        textContent: 'Owner B synthetic document',
        text_content: 'Owner B synthetic document',
      },
    ],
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
  DOCUMENT_A_ID,
  DOCUMENT_B_ID,
  createInitialStore,
  cloneStore,
};
