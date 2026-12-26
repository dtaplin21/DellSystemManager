'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { readRepoFile, repoPath, ROOT } = require('./helpers/source');
const { createRouteHarness } = require('./helpers/bootstrap-routes');
const { runProductionUploadChild } = require('./helpers/production-upload');
const {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  DOCUMENT_A_ID,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { installSyntheticEnvironment } = require('./helpers/isolation-guard');

const UPLOADS_ROOT = repoPath('backend/uploads');
const PROJECT_A_DIR = path.join(UPLOADS_ROOT, PROJECT_A_ID);
const UPLOAD_NAME = 'phase6-operability-owner-a.txt';
const UPLOAD_BODY = 'phase6-operability-synthetic-upload';

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((name) => path.join(dir, name));
}

function durableStorageConfigured() {
  return Boolean(
    process.env.S3_BUCKET ||
      process.env.OBJECT_STORE_BUCKET ||
      process.env.STORAGE_BUCKET ||
      process.env.AWS_ACCESS_KEY_ID
  );
}

function readUploadPersistenceSources() {
  const documentsPath = 'backend/routes/documents.js';
  const documents = readRepoFile(documentsPath);
  const sources = [documents];
  const extraFiles = ['backend/utils/projectUploadPath.js'];
  extraFiles.forEach((relativePath) => {
    const absolute = repoPath(relativePath);
    if (fs.existsSync(absolute)) {
      sources.push(fs.readFileSync(absolute, 'utf8'));
    }
  });
  const requirePattern = /require\(['"](\.[^'"]+)['"]\)/g;
  let match = requirePattern.exec(documents);
  while (match) {
    const request = match[1];
    if (/storage|upload|object|durable|adapter/i.test(request)) {
      const resolvedBase = path.resolve(path.dirname(repoPath(documentsPath)), request);
      const candidates = [resolvedBase, `${resolvedBase}.js`, path.join(resolvedBase, 'index.js')];
      const found = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
      if (found && found.startsWith(ROOT)) {
        sources.push(fs.readFileSync(found, 'utf8'));
      }
    }
    match = requirePattern.exec(documents);
  }
  return sources.join('\n');
}

function hasFailClosedDurableGate(source) {
  const productionOrRequired =
    /NODE_ENV\s*===?\s*['"]production['"]/.test(source) ||
    /isProduction/.test(source) ||
    /STORAGE_REQUIRE_DURABLE/.test(source) ||
    /requireDurable/.test(source) ||
    /durableStorageRequired/.test(source) ||
    /REQUIRE_DURABLE/.test(source);
  const failClosed =
    /fail[- ]closed/i.test(source) ||
    /durable storage/i.test(source) ||
    /object store/i.test(source) ||
    /OBJECT_STORE/.test(source) ||
    /STORAGE_UNAVAILABLE/.test(source) ||
    /STORAGE_REQUIRE_DURABLE/.test(source) ||
    /no (configured )?(durable|object) store/i.test(source) ||
    /status\(503\)/.test(source) ||
    /storage unavailable/i.test(source) ||
    /durable storage is required/i.test(source);
  return productionOrRequired && failClosed;
}

describe('P6-08 upload persistence fail-closed requirement', () => {
  test('isolated tests do not configure a production object store', () => {
    expect(durableStorageConfigured()).toBe(false);
  });

  test('in-process isolation still refuses NODE_ENV=production', () => {
    expect(() => installSyntheticEnvironment('production')).toThrow(/NODE_ENV=production is refused/);
    installSyntheticEnvironment('test');
  });

  test('production or required durable storage has a fail-closed source gate', () => {
    const source = readUploadPersistenceSources();
    expect(hasFailClosedDurableGate(source)).toBe(true);
  });
});

describe('P6-08 runtime upload persistence and ownership', () => {
  let harness;
  let createdProjectDir = false;
  let preexisting = new Set();
  let outsideDir;
  let outsidePath;

  beforeAll(async () => {
    harness = await createRouteHarness();
    createdProjectDir = !fs.existsSync(PROJECT_A_DIR);
    fs.mkdirSync(PROJECT_A_DIR, { recursive: true });
    preexisting = new Set(listFiles(PROJECT_A_DIR));
  });

  afterAll(async () => {
    listFiles(PROJECT_A_DIR).forEach((filePath) => {
      if (!preexisting.has(filePath) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        fs.unlinkSync(filePath);
      }
    });
    if (createdProjectDir && fs.existsSync(PROJECT_A_DIR) && listFiles(PROJECT_A_DIR).length === 0) {
      fs.rmdirSync(PROJECT_A_DIR);
    }
    if (outsideDir && fs.existsSync(outsideDir)) {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test('isolated non-production tests may keep a confined local adapter', async () => {
    expect(process.env.NODE_ENV).not.toBe('production');
    expect(durableStorageConfigured()).toBe(false);
    const before = new Set(listFiles(PROJECT_A_DIR));
    const form = new FormData();
    form.append('documents', new Blob([UPLOAD_BODY], { type: 'text/plain' }), UPLOAD_NAME);

    const upload = await harness.request('POST', `/api/documents/${PROJECT_A_ID}/upload`, {
      headers: authHeader(OWNER_A.token),
      formData: form,
    });

    const created = listFiles(PROJECT_A_DIR).filter((filePath) => !before.has(filePath));
    if (upload.status >= 400) {
      expect(created).toEqual([]);
      return;
    }

    expect(upload.status).toBe(200);
    expect(created.length).toBeGreaterThan(0);
    created.forEach((filePath) => {
      expect(filePath.startsWith(PROJECT_A_DIR + path.sep)).toBe(true);
    });
  });

  test('production or required durable storage fails closed and does not persist customer uploads only to local disk', async () => {
    const result = await runProductionUploadChild();
    expect(result.nodeEnv).toBe('production');
    expect(result.storageRequireDurable).toBe('1');
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.persistedLocally).toBe(false);
    expect(result.createdCount).toBe(0);
  });

  test('owner B cannot read owner A document objects', async () => {
    const list = await harness.request('GET', `/api/documents/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_B.token),
    });
    expect(list.status).toBe(404);
    expect(JSON.stringify(list.body || list.text || '')).not.toContain('secret-document-a');

    const download = await harness.request('GET', `/api/documents/download/${DOCUMENT_A_ID}`, {
      headers: authHeader(OWNER_B.token),
    });
    expect([403, 404]).toContain(download.status);
    expect(download.text || '').not.toContain('Owner A synthetic document');
  });

  test('Phase 2/4 path confinement remains for local temp adapter reads', async () => {
    outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase6-operability-outside-'));
    outsidePath = path.join(outsideDir, 'outside-project-upload.txt');
    fs.writeFileSync(outsidePath, 'phase6-outside-secret');

    harness.store().documents.push({
      id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd6c1',
      projectId: PROJECT_A_ID,
      project_id: PROJECT_A_ID,
      name: 'outside.txt',
      type: 'text/plain',
      size: 22,
      path: outsidePath,
      uploadedBy: OWNER_A.id,
      uploaded_by: OWNER_A.id,
      textContent: 'should-not-be-read',
    });

    const download = await harness.request('GET', '/api/documents/download/dddddddd-dddd-4ddd-8ddd-ddddddddd6c1', {
      headers: authHeader(OWNER_A.token),
    });
    expect(download.status).toBe(404);
    expect(download.text || '').not.toContain('phase6-outside-secret');
    expect(fs.existsSync(outsidePath)).toBe(true);
    expect(readRepoFile('backend/routes/documents.js')).toMatch(/confineDocumentPath/);
    expect(readRepoFile('backend/utils/projectUploadPath.js')).toMatch(/function confineDocumentPath/);
  });
});
