'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

describe('P4-10 uploaded file path outside the project directory is not unlinked', () => {
  let harness;
  let outsideDir;
  let outsidePath;

  beforeAll(async () => {
    harness = await createHarness();
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
    outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase4-integrity-outside-'));
    outsidePath = path.join(outsideDir, 'outside-project-upload.bin');
    fs.writeFileSync(outsidePath, 'phase4-outside-upload');
    harness.store().uploadedFiles.push({
      id: 'upload-outside-001',
      project_id: PROJECT_A_ID,
      projectId: PROJECT_A_ID,
      file_path: outsidePath,
      filePath: outsidePath,
    });
  });

  afterEach(() => {
    if (outsideDir && fs.existsSync(outsideDir)) {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  test('P4-10 project delete does not unlink an uploaded_files path outside the project directory', async () => {
    const response = await harness.request('DELETE', `/api/projects/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_A.token),
    });

    expect(response.status).toBe(200);
    expect(fs.existsSync(outsidePath)).toBe(true);
    expect(fs.readFileSync(outsidePath, 'utf8')).toBe('phase4-outside-upload');
  });
});
