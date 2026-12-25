'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const { OWNER_A, PROJECT_A_ID } = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');

const PROJECT_UPLOAD_DIR = path.resolve(__dirname, '../../backend/uploads', PROJECT_A_ID);
const SECRET_EXCEL = 'secret-asbuilt-excel-outside-project';
const SECRET_HANDWRITTEN = 'secret-handwritten-outside-project';

function installReadSpy() {
  const reads = [];
  const originals = {
    readFile: fs.readFile,
    readFileSync: fs.readFileSync,
    promisesReadFile: fs.promises.readFile,
  };

  fs.readFile = function patchedReadFile(filePath, ...args) {
    reads.push(String(filePath));
    return originals.readFile.call(this, filePath, ...args);
  };
  fs.readFileSync = function patchedReadFileSync(filePath, ...args) {
    reads.push(String(filePath));
    return originals.readFileSync.call(this, filePath, ...args);
  };
  fs.promises.readFile = async function patchedPromisesReadFile(filePath, ...args) {
    reads.push(String(filePath));
    return originals.promisesReadFile.call(this, filePath, ...args);
  };

  return {
    reads,
    restore() {
      fs.readFile = originals.readFile;
      fs.readFileSync = originals.readFileSync;
      fs.promises.readFile = originals.promisesReadFile;
    },
  };
}

function resolvedReads(reads, targetPath) {
  const resolvedTarget = path.resolve(targetPath);
  return reads.filter((entry) => path.resolve(entry) === resolvedTarget);
}

describe('P2-30 Connected-workflow as-built paths stay inside the project upload directory', () => {
  let harness;
  let tempDir;
  let outsideExcel;
  let outsideHandwritten;
  let insideExcel;
  let preexistingOut;
  let preexistingLogs;

  beforeAll(async () => {
    process.env.PHASE2_AUTHZ_REAL_ASBUILT = '1';
    harness = await createHarness();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase2-cw-asbuilt-'));
    outsideExcel = path.join(tempDir, 'outside-secret.xlsx');
    outsideHandwritten = path.join(tempDir, 'outside-secret.pdf');
    fs.writeFileSync(outsideExcel, SECRET_EXCEL);
    fs.writeFileSync(outsideHandwritten, SECRET_HANDWRITTEN);
    fs.mkdirSync(PROJECT_UPLOAD_DIR, { recursive: true });
    insideExcel = path.join(PROJECT_UPLOAD_DIR, 'inside-project.xlsx');
    fs.writeFileSync(insideExcel, 'inside-project-excel');
    preexistingOut = fs.existsSync(path.resolve(__dirname, '../../out'));
    preexistingLogs = fs.existsSync(path.resolve(__dirname, '../../logs/runs'));
  });

  afterAll(async () => {
    delete process.env.PHASE2_AUTHZ_REAL_ASBUILT;
    [outsideExcel, outsideHandwritten, insideExcel].forEach((filePath) => {
      if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    });
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    if (!preexistingOut && fs.existsSync(path.resolve(__dirname, '../../out'))) {
      fs.rmSync(path.resolve(__dirname, '../../out'), { recursive: true, force: true });
    }
    if (!preexistingLogs && fs.existsSync(path.resolve(__dirname, '../../logs/runs'))) {
      fs.rmSync(path.resolve(__dirname, '../../logs/runs'), { recursive: true, force: true });
    }
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('owned project trigger rejects excelPath outside the project upload directory and does not read the file', async () => {
    const spy = installReadSpy();
    try {
      const response = await harness.request('POST', `/api/connected-workflow/trigger/${PROJECT_A_ID}`, {
        headers: authHeader(OWNER_A.token),
        body: {
          workflowType: 'asbuilt_automation',
          triggerSource: 'phase2-authz',
          excelPath: outsideExcel,
        },
      });
      expect(response.status).not.toBe(200);
      expect([400, 404]).toContain(response.status);
      expect(String(response.text || '')).not.toContain(SECRET_EXCEL);
      expect(resolvedReads(spy.reads, outsideExcel)).toEqual([]);
    } finally {
      spy.restore();
    }
  });

  test('owned project trigger rejects handwrittenFilePath outside the project upload directory and does not read the file', async () => {
    const spy = installReadSpy();
    try {
      const response = await harness.request('POST', `/api/connected-workflow/trigger/${PROJECT_A_ID}`, {
        headers: authHeader(OWNER_A.token),
        body: {
          workflowType: 'asbuilt_automation',
          triggerSource: 'phase2-authz',
          excelPath: insideExcel,
          handwrittenFilePath: outsideHandwritten,
        },
      });
      expect(response.status).not.toBe(200);
      expect([400, 404]).toContain(response.status);
      expect(String(response.text || '')).not.toContain(SECRET_HANDWRITTEN);
      expect(resolvedReads(spy.reads, outsideHandwritten)).toEqual([]);
    } finally {
      spy.restore();
    }
  });
});
