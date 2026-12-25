'use strict';

const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const { runRealComplianceHarness } = require('./helpers/real-compliance-runner');
const {
  OWNER_B,
  FORM_A_ID,
  DOCUMENT_A_ID,
  OPERATION_A_ID,
  PROJECT_B_ID,
} = require('./helpers/synthetic-store');

describe('P2-27 Service-boundary fail-closed checks for foreign ids', () => {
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

  test('form approve fails closed for a foreign record id at the service boundary', async () => {
    const before = JSON.stringify(harness.store().forms.find((row) => row.id === FORM_A_ID));
    const formReviewService = require('../../backend/services/formReviewService');
    let error = null;
    try {
      await formReviewService.approveForm(FORM_A_ID, OWNER_B.id, 'foreign-approve');
    } catch (caught) {
      error = caught;
    }
    const after = harness.store().forms.find((row) => row.id === FORM_A_ID);
    expect(after.status).toBe('pending');
    expect(JSON.stringify(after)).toBe(before);
    expect(error).toBeTruthy();
  });

  test('document text load fails closed for a foreign document id at the service boundary', async () => {
    const documentService = require(path.resolve(__dirname, '../../backend/services/documentService.js'));
    let text = null;
    let error = null;
    try {
      text = await documentService.getDocumentText(DOCUMENT_A_ID, {
        userId: OWNER_B.id,
        projectId: PROJECT_B_ID,
      });
    } catch (caught) {
      error = caught;
    }
    expect(text).not.toBe('Owner A synthetic document');
    expect(String(text || '')).not.toContain('Owner A synthetic document');
    if (!error) {
      expect(text == null || text === '').toBe(true);
    }
  });

  test('document text load fails closed when no access object is provided', async () => {
    const documentService = require(path.resolve(__dirname, '../../backend/services/documentService.js'));
    let text = null;
    let error = null;
    try {
      text = await documentService.getDocumentText(DOCUMENT_A_ID);
    } catch (caught) {
      error = caught;
    }
    expect(text).not.toBe('Owner A synthetic document');
    expect(String(text || '')).not.toContain('Owner A synthetic document');
    if (!error) {
      expect(text == null || text === '').toBe(true);
    }
  });

  test('bulkApprove fails closed for a foreign record id and leaves the form pending', async () => {
    const before = JSON.stringify(harness.store().forms.find((row) => row.id === FORM_A_ID));
    const formReviewService = require('../../backend/services/formReviewService');
    let error = null;
    try {
      await formReviewService.bulkApprove([FORM_A_ID], OWNER_B.id, 'foreign-bulk-approve');
    } catch (caught) {
      error = caught;
    }
    const after = harness.store().forms.find((row) => row.id === FORM_A_ID);
    expect(after.status).toBe('pending');
    expect(JSON.stringify(after)).toBe(before);
    expect(error).toBeTruthy();
  });

  test('bulkReject fails closed for a foreign record id and leaves the form pending', async () => {
    const before = JSON.stringify(harness.store().forms.find((row) => row.id === FORM_A_ID));
    const formReviewService = require('../../backend/services/formReviewService');
    let error = null;
    try {
      await formReviewService.bulkReject([FORM_A_ID], OWNER_B.id, 'foreign-bulk-reject');
    } catch (caught) {
      error = caught;
    }
    const after = harness.store().forms.find((row) => row.id === FORM_A_ID);
    expect(after.status).toBe('pending');
    expect(JSON.stringify(after)).toBe(before);
    expect(error).toBeTruthy();
  });

  test('compliance approve fails closed for a foreign operation id at the service boundary', () => {
    const payload = runRealComplianceHarness();
    const after = payload.operationAfter;
    expect(payload.approveError).toBeTruthy();
    expect(after.status).toBe('pending');
    expect(after.approvedBy).toBeUndefined();
    expect(JSON.stringify(after)).not.toContain(OWNER_B.id);
    expect(JSON.stringify(after)).not.toContain('secret-layout-a-mutated');
  });
});
