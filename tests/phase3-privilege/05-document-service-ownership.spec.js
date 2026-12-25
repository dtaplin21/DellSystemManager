'use strict';

const path = require('path');
const { getRuntime } = require('./helpers/mock-boundary');
const { OWNER_A, OWNER_B, PROJECT_A_ID, DOCUMENT_A_ID } = require('./helpers/synthetic-store');
const { assertIsolatedHarness } = require('./helpers/isolation-guard');

describe('P3-T9 documentService ownership lock', () => {
  let documentService;

  beforeAll(() => {
    assertIsolatedHarness();
    getRuntime().reset();
    documentService = require(path.resolve(__dirname, '../../backend/services/documentService.js'));
  });

  beforeEach(() => {
    getRuntime().reset();
  });

  test('P3-T9 owner B getDocumentText for owner A document returns null', async () => {
    const text = await documentService.getDocumentText(DOCUMENT_A_ID, {
      userId: OWNER_B.id,
      projectId: PROJECT_A_ID,
    });
    expect(text).toBeNull();
    expect(String(text || '')).not.toContain('Owner A synthetic document');
  });

  test('P3-T9 owner A getDocumentText still returns owned document text', async () => {
    const text = await documentService.getDocumentText(DOCUMENT_A_ID, {
      userId: OWNER_A.id,
      projectId: PROJECT_A_ID,
    });
    expect(text).toBe('Owner A synthetic document');
  });
});
