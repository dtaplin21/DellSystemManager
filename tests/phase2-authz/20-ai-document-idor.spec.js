'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_B,
  PROJECT_B_ID,
  DOCUMENT_A_ID,
  REQUIREMENTS_A_ID,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { bodyText } = require('./helpers/assertions');

describe('P2-20 AI document IDOR using caller project and victim documentIds', () => {
  let harness;

  beforeAll(async () => {
    harness = await createHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('owner B cannot analyze owner A documents through POST /api/ai/analyze-panel-requirements', async () => {
    const beforeRequirements = JSON.stringify(harness.store().requirements);
    const beforeA = JSON.stringify(
      harness.store().requirements.find((row) => row.id === REQUIREMENTS_A_ID)
    );

    const response = await harness.request('POST', '/api/ai/analyze-panel-requirements', {
      headers: authHeader(OWNER_B.token),
      body: { projectId: PROJECT_B_ID, documentIds: [DOCUMENT_A_ID] },
    });

    expect(response.status).toBe(404);
    expect(bodyText(response)).not.toContain('secret-document-a');
    expect(bodyText(response)).not.toContain('Owner A synthetic document');
    expect(JSON.stringify(harness.store().requirements.find((row) => row.id === REQUIREMENTS_A_ID))).toBe(beforeA);
    expect(JSON.stringify(harness.store().requirements)).toBe(beforeRequirements);
  });

  test('owner B cannot load owner A documents through POST /api/ai/test-document-analysis', async () => {
    const beforeRequirements = JSON.stringify(harness.store().requirements);
    const response = await harness.request('POST', '/api/ai/test-document-analysis', {
      headers: authHeader(OWNER_B.token),
      body: {
        projectId: PROJECT_B_ID,
        documents: [{ id: DOCUMENT_A_ID, name: 'secret-document-a' }],
      },
    });

    expect(response.status).toBe(404);
    expect(bodyText(response)).not.toContain('secret-document-a');
    expect(bodyText(response)).not.toContain('Owner A synthetic document');
    expect(JSON.stringify(harness.store().requirements)).toBe(beforeRequirements);
  });
});
