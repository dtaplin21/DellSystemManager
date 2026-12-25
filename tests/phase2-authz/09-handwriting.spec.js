'use strict';

const fs = require('fs');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_B,
  PROJECT_A_ID,
  REPORT_A_FILENAME,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { assertUnauthorized, bodyText } = require('./helpers/assertions');

const UPLOADS_DIR = path.resolve(__dirname, '../../backend/uploads');

describe('P2-09 Handwriting tenant isolation', () => {
  let harness;
  let reportPath;

  beforeAll(async () => {
    harness = await createHarness();
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    reportPath = path.join(UPLOADS_DIR, REPORT_A_FILENAME);
    fs.writeFileSync(reportPath, Buffer.from('secret-report-a'));
  });

  afterAll(async () => {
    if (reportPath && fs.existsSync(reportPath)) {
      fs.unlinkSync(reportPath);
    }
    if (fs.existsSync(UPLOADS_DIR)) {
      fs.readdirSync(UPLOADS_DIR).forEach((name) => {
        if (name.startsWith(`QC_Report_${PROJECT_A_ID}_`) && name.endsWith('.xlsx')) {
          fs.unlinkSync(path.join(UPLOADS_DIR, name));
        }
      });
    }
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('unauthenticated handwriting routes are rejected', async () => {
    const download = await harness.request('GET', `/api/handwriting/download/${REPORT_A_FILENAME}`);
    assertUnauthorized(download);
  });

  test('owner B cannot scan against project A', async () => {
    const form = new FormData();
    form.append('projectId', PROJECT_A_ID);
    form.append('qcForm', new Blob(['synthetic-image'], { type: 'image/png' }), 'qc.png');
    const response = await harness.request('POST', '/api/handwriting/scan', {
      headers: authHeader(OWNER_B.token),
      formData: form,
    });
    expect(response.status).toBe(404);
    expect(bodyText(response)).not.toContain(PROJECT_A_ID);
    expect(response.body && response.body.success).not.toBe(true);
  });

  test('owner B cannot download, preview, or cleanup owner A report filename', async () => {
    const headers = authHeader(OWNER_B.token);
    const download = await harness.request('GET', `/api/handwriting/download/${REPORT_A_FILENAME}`, { headers });
    const preview = await harness.request('GET', `/api/handwriting/preview/${REPORT_A_FILENAME}`, { headers });
    const cleanup = await harness.request('DELETE', `/api/handwriting/cleanup/${REPORT_A_FILENAME}`, { headers });

    [download, preview, cleanup].forEach((response) => {
      expect(response.status).toBe(404);
      expect(bodyText(response)).not.toContain('secret-report-a');
    });
    expect(fs.existsSync(reportPath)).toBe(true);
    expect(fs.readFileSync(reportPath, 'utf8')).toBe('secret-report-a');
  });
});
