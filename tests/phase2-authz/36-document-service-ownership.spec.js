'use strict';

const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  DOCUMENT_A_ID,
} = require('./helpers/synthetic-store');

function loadRealDocumentService() {
  return require(path.resolve(__dirname, '../../backend/services/documentService.js'));
}

function serializedDocuments(documents) {
  return JSON.stringify(documents || []);
}

describe('P2-36 Document service text loads require caller ownership', () => {
  let harness;
  let documentService;

  beforeAll(async () => {
    harness = await createHarness();
    documentService = loadRealDocumentService();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('getDocumentText with a matching projectId and no userId returns null', async () => {
    const text = await documentService.getDocumentText(DOCUMENT_A_ID, {
      projectId: PROJECT_A_ID,
    });
    expect(text).toBeNull();
    expect(String(text || '')).not.toContain('Owner A synthetic document');
  });

  test('getProjectDocuments with no userId does not return owner A document text', async () => {
    const documents = await documentService.getProjectDocuments(PROJECT_A_ID);
    const serialized = serializedDocuments(documents);
    expect(serialized).not.toContain('Owner A synthetic document');
    expect(serialized).not.toContain('secret-document-a');
    (documents || []).forEach((document) => {
      expect(document.text || document.text_content || document.textContent || '').not.toContain(
        'Owner A synthetic document'
      );
    });
  });

  test('owner B getProjectDocuments for owner A project does not return owner A document text', async () => {
    const documents = await documentService.getProjectDocuments(PROJECT_A_ID, {
      userId: OWNER_B.id,
    });
    const serialized = serializedDocuments(documents);
    expect(serialized).not.toContain('Owner A synthetic document');
    expect(serialized).not.toContain('secret-document-a');
  });

  test('owner A getDocumentText with userId still returns owned document text', async () => {
    const text = await documentService.getDocumentText(DOCUMENT_A_ID, {
      userId: OWNER_A.id,
      projectId: PROJECT_A_ID,
    });
    expect(text).toBe('Owner A synthetic document');
  });
});
