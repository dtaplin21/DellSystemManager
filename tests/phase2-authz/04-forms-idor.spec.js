'use strict';

const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_B, COLLABORATOR_C, PROJECT_A_ID, FORM_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertUnauthorized, assertNotFoundProject, assertNoResourceLeak, bodyText } = require('./helpers/assertions');

describe('P2-04 Forms IDOR', () => {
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

  test('unauthenticated forms routes are rejected', async () => {
    const list = await harness.request('GET', `/api/forms/${PROJECT_A_ID}`);
    const approve = await harness.request('POST', `/api/forms/${FORM_A_ID}/approve`, { body: { notes: 'x' } });
    assertUnauthorized(list);
    assertUnauthorized(approve);
  });

  test.each([OWNER_B, COLLABORATOR_C])('$email cannot GET owner A forms, stats, or pending', async (actor) => {
    const headers = authHeader(actor.token);
    const list = await harness.request('GET', `/api/forms/${PROJECT_A_ID}`, { headers });
    const stats = await harness.request('GET', `/api/forms/${PROJECT_A_ID}/stats`, { headers });
    const pending = await harness.request('GET', `/api/forms/${PROJECT_A_ID}/pending`, { headers });
    assertNotFoundProject(list);
    assertNotFoundProject(stats);
    assertNotFoundProject(pending);
    expect(bodyText(list)).not.toContain('secret-form-a');
  });

  test('owner B cannot approve, reject, ai-review, auto-approve, bulk-approve, or bulk-reject owner A record ids', async () => {
    const before = harness.store().forms.find((row) => row.id === FORM_A_ID);
    const snapshot = JSON.stringify(before);
    const headers = authHeader(OWNER_B.token);

    const approve = await harness.request('POST', `/api/forms/${FORM_A_ID}/approve`, {
      headers,
      body: { notes: 'idor-approve' },
    });
    const reject = await harness.request('POST', `/api/forms/${FORM_A_ID}/reject`, {
      headers,
      body: { reason: 'idor-reject' },
    });
    const aiReview = await harness.request('POST', `/api/forms/${FORM_A_ID}/ai-review`, { headers, body: {} });
    const autoApprove = await harness.request('POST', `/api/forms/${FORM_A_ID}/auto-approve`, {
      headers,
      body: { confidence_threshold: 0.1 },
    });
    const bulkApprove = await harness.request('POST', '/api/forms/bulk-approve', {
      headers,
      body: { recordIds: [FORM_A_ID], notes: 'idor-bulk' },
    });
    const bulkReject = await harness.request('POST', '/api/forms/bulk-reject', {
      headers,
      body: { recordIds: [FORM_A_ID], reason: 'idor-bulk-reject' },
    });

    [approve, reject, aiReview, autoApprove, bulkApprove, bulkReject].forEach((response) => {
      expect(response.status).toBe(404);
      assertNoResourceLeak(response);
    });

    const after = harness.store().forms.find((row) => row.id === FORM_A_ID);
    expect(JSON.stringify(after)).toBe(snapshot);
    expect(after.status).toBe('pending');
  });
});
