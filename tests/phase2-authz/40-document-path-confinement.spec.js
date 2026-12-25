'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHarness } = require('./helpers/bootstrap-backend');
const {
  OWNER_A,
  OWNER_B,
  PROJECT_A_ID,
  PROJECT_B_ID,
  DOCUMENT_A_ID,
} = require('./helpers/synthetic-store');
const { authHeader } = require('./helpers/http');
const { bodyText } = require('./helpers/assertions');

const UPLOADS_ROOT = path.resolve(__dirname, '../../backend/uploads');
const PROJECT_A_DIR = path.join(UPLOADS_ROOT, PROJECT_A_ID);
const PROJECT_B_DIR = path.join(UPLOADS_ROOT, PROJECT_B_ID);

const OWNER_B_SECRET = 'secret-owner-b-project-upload-file';
const SHARED_ROOT_SECRET = 'secret-shared-uploads-root-leftover';
const OUTSIDE_ROOT_SECRET = 'secret-outside-upload-roots-file';
const OWNER_A_UPLOAD_MARKER = 'owner-a-confined-upload-marker';
const STORED_DOC_ID = 'dddddddd-4040-4040-8040-dddddddd4040';

function loadRealDocumentService() {
  return require(path.resolve(__dirname, '../../backend/services/documentService.js'));
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((name) => path.join(dir, name));
}

function isInsideDirectory(filePath, directory) {
  if (!filePath || typeof filePath !== 'string') return false;
  const resolvedFile = path.resolve(filePath);
  const resolvedDir = path.resolve(directory);
  return resolvedFile === resolvedDir || resolvedFile.startsWith(resolvedDir + path.sep);
}

function projectDocuments(store) {
  return (store.documents || []).filter(
    (doc) => doc.projectId === PROJECT_A_ID || doc.project_id === PROJECT_A_ID
  );
}

function documentsWithResolvedPath(store, targetPath) {
  const resolvedTarget = path.resolve(targetPath);
  return (store.documents || []).filter((doc) => doc.path && path.resolve(doc.path) === resolvedTarget);
}

function findDocumentByName(store, name) {
  return (store.documents || []).find((doc) => doc.name === name) || null;
}

function installFsSpy() {
  const reads = [];
  const unlinks = [];
  const originals = {
    readFile: fs.readFile,
    readFileSync: fs.readFileSync,
    promisesReadFile: fs.promises.readFile,
    createReadStream: fs.createReadStream,
    unlink: fs.unlink,
    unlinkSync: fs.unlinkSync,
    promisesUnlink: fs.promises.unlink,
  };

  function recordRead(filePath) {
    reads.push(String(filePath));
  }

  function recordUnlink(filePath) {
    unlinks.push(String(filePath));
  }

  fs.readFile = function patchedReadFile(filePath, ...args) {
    recordRead(filePath);
    return originals.readFile.call(this, filePath, ...args);
  };
  fs.readFileSync = function patchedReadFileSync(filePath, ...args) {
    recordRead(filePath);
    return originals.readFileSync.call(this, filePath, ...args);
  };
  fs.promises.readFile = async function patchedPromisesReadFile(filePath, ...args) {
    recordRead(filePath);
    return originals.promisesReadFile.call(this, filePath, ...args);
  };
  fs.createReadStream = function patchedCreateReadStream(filePath, ...args) {
    recordRead(filePath);
    return originals.createReadStream.call(this, filePath, ...args);
  };
  fs.unlink = function patchedUnlink(filePath, ...args) {
    recordUnlink(filePath);
    return originals.unlink.call(this, filePath, ...args);
  };
  fs.unlinkSync = function patchedUnlinkSync(filePath, ...args) {
    recordUnlink(filePath);
    return originals.unlinkSync.call(this, filePath, ...args);
  };
  fs.promises.unlink = async function patchedPromisesUnlink(filePath, ...args) {
    recordUnlink(filePath);
    return originals.promisesUnlink.call(this, filePath, ...args);
  };

  return {
    reads,
    unlinks,
    restore() {
      fs.readFile = originals.readFile;
      fs.readFileSync = originals.readFileSync;
      fs.promises.readFile = originals.promisesReadFile;
      fs.createReadStream = originals.createReadStream;
      fs.unlink = originals.unlink;
      fs.unlinkSync = originals.unlinkSync;
      fs.promises.unlink = originals.promisesUnlink;
    },
  };
}

function resolvedHits(entries, targetPath) {
  const resolvedTarget = path.resolve(targetPath);
  return entries.filter((entry) => path.resolve(entry) === resolvedTarget);
}

function seedStoredDocument(store, filePath, name) {
  store.documents.push({
    id: STORED_DOC_ID,
    projectId: PROJECT_A_ID,
    project_id: PROJECT_A_ID,
    name,
    type: 'text/plain',
    size: 64,
    path: filePath,
    uploadedAt: '2026-01-01T00:00:00.000Z',
    uploadedBy: OWNER_A.id,
    text: null,
    textContent: null,
    text_content: null,
  });
}

async function updateContext(harness, action, data) {
  return harness.request('POST', `/api/connected-workflow/update-context/${PROJECT_A_ID}`, {
    headers: authHeader(OWNER_A.token),
    body: {
      componentType: 'documents',
      action,
      data,
    },
  });
}

async function assertNoForeignContent(harness, documentService, documentId, secret, foreignPath) {
  const spy = installFsSpy();
  try {
    if (documentId) {
      const download = await harness.request('GET', `/api/documents/download/${documentId}`, {
        headers: authHeader(OWNER_A.token),
      });
      expect(bodyText(download)).not.toContain(secret);

      const extracted = await documentService.getDocumentText(documentId, {
        userId: OWNER_A.id,
        projectId: PROJECT_A_ID,
      });
      expect(String(extracted || '')).not.toContain(secret);

      const listed = await harness.request('GET', `/api/documents/${PROJECT_A_ID}`, {
        headers: authHeader(OWNER_A.token),
      });
      expect(bodyText(listed)).not.toContain(secret);
    }

    expect(resolvedHits(spy.reads, foreignPath)).toEqual([]);
  } finally {
    spy.restore();
  }
}

describe('P2-40 SEC-P2-NS-01 document paths stay inside the owned project upload directory', () => {
  let harness;
  let documentService;
  let mockedDocumentService;
  let originalExtractTextFromFile;
  let tempDir;
  let ownerBFile;
  let leftoverFile;
  let outsideFile;
  let ownerASeedFile;
  let createdProjectBDir;
  let preexistingRootFiles;
  let preexistingProjectAFiles;
  let preexistingProjectBFiles;

  const foreignCases = () => [
    {
      label: 'Owner B project upload directory',
      filePath: ownerBFile,
      secret: OWNER_B_SECRET,
    },
    {
      label: 'shared backend/uploads root leftover',
      filePath: leftoverFile,
      secret: SHARED_ROOT_SECRET,
    },
    {
      label: 'path outside upload roots',
      filePath: outsideFile,
      secret: OUTSIDE_ROOT_SECRET,
    },
  ];

  beforeAll(async () => {
    harness = await createHarness();
    documentService = loadRealDocumentService();
    mockedDocumentService = require('./mocks/documentService');
    originalExtractTextFromFile = mockedDocumentService.extractTextFromFile;
    mockedDocumentService.extractTextFromFile = (...args) => documentService.extractTextFromFile(...args);

    fs.mkdirSync(PROJECT_A_DIR, { recursive: true });
    createdProjectBDir = !fs.existsSync(PROJECT_B_DIR);
    fs.mkdirSync(PROJECT_B_DIR, { recursive: true });

    preexistingRootFiles = new Set(listFiles(UPLOADS_ROOT).filter((filePath) => fs.statSync(filePath).isFile()));
    preexistingProjectAFiles = new Set(listFiles(PROJECT_A_DIR));
    preexistingProjectBFiles = new Set(listFiles(PROJECT_B_DIR));

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase2-doc-path-'));
    ownerBFile = path.join(PROJECT_B_DIR, 'owner-b-secret.txt');
    leftoverFile = path.join(UPLOADS_ROOT, 'phase2-p40-shared-root-leftover.txt');
    outsideFile = path.join(tempDir, 'outside-upload-roots.txt');
    ownerASeedFile = path.join(PROJECT_A_DIR, 'owner-a-seed.txt');

    fs.writeFileSync(ownerBFile, OWNER_B_SECRET);
    fs.writeFileSync(leftoverFile, SHARED_ROOT_SECRET);
    fs.writeFileSync(outsideFile, OUTSIDE_ROOT_SECRET);
    fs.writeFileSync(ownerASeedFile, 'owner-a-seed-confined-content');
  });

  afterAll(async () => {
    if (mockedDocumentService && originalExtractTextFromFile) {
      mockedDocumentService.extractTextFromFile = originalExtractTextFromFile;
    }

    [ownerBFile, leftoverFile, ownerASeedFile].forEach((filePath) => {
      if (filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        fs.unlinkSync(filePath);
      }
    });
    if (outsideFile && fs.existsSync(outsideFile)) fs.unlinkSync(outsideFile);
    if (tempDir && fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true, force: true });

    listFiles(UPLOADS_ROOT)
      .filter((filePath) => fs.existsSync(filePath) && fs.statSync(filePath).isFile())
      .forEach((filePath) => {
        if (!preexistingRootFiles.has(filePath)) fs.unlinkSync(filePath);
      });
    listFiles(PROJECT_A_DIR).forEach((filePath) => {
      if (!preexistingProjectAFiles.has(filePath) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        fs.unlinkSync(filePath);
      }
    });
    listFiles(PROJECT_B_DIR).forEach((filePath) => {
      if (!preexistingProjectBFiles.has(filePath) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        fs.unlinkSync(filePath);
      }
    });
    if (createdProjectBDir && fs.existsSync(PROJECT_B_DIR) && listFiles(PROJECT_B_DIR).length === 0) {
      fs.rmdirSync(PROJECT_B_DIR);
    }
    if (harness) await harness.close();
  });

  beforeEach(() => {
    harness.reset();
  });

  test.each([
    ['Owner B project upload directory'],
    ['shared backend/uploads root leftover'],
    ['path outside upload roots'],
  ])('owner A update-context documents add with a path in the %s does not persist or expose that file', async (label) => {
    const fixture = foreignCases().find((entry) => entry.label === label);
    const documentName = `p40-add-${label.replace(/\s+/g, '-')}.txt`;

    const response = await updateContext(harness, 'add', {
      name: documentName,
      type: 'text/plain',
      size: 64,
      path: fixture.filePath,
      uploadedBy: OWNER_A.id,
    });

    expect(documentsWithResolvedPath(harness.store(), fixture.filePath)).toEqual([]);
    projectDocuments(harness.store()).forEach((doc) => {
      if (doc.name === documentName) {
        expect(isInsideDirectory(doc.path, PROJECT_A_DIR)).toBe(true);
      }
    });
    expect(bodyText(response)).not.toContain(fixture.secret);

    const added = findDocumentByName(harness.store(), documentName);
    await assertNoForeignContent(
      harness,
      documentService,
      added && added.id,
      fixture.secret,
      fixture.filePath
    );
  });

  test.each([
    ['Owner B project upload directory'],
    ['shared backend/uploads root leftover'],
    ['path outside upload roots'],
  ])('owner A update-context documents update with a path in the %s does not persist or expose that file', async (label) => {
    const fixture = foreignCases().find((entry) => entry.label === label);
    const documentName = `p40-update-${label.replace(/\s+/g, '-')}.txt`;
    seedStoredDocument(harness.store(), ownerASeedFile, documentName);

    const response = await updateContext(harness, 'update', {
      id: STORED_DOC_ID,
      name: documentName,
      type: 'text/plain',
      size: 64,
      path: fixture.filePath,
    });

    const updated = harness.store().documents.find((doc) => doc.id === STORED_DOC_ID);
    expect(updated).toBeTruthy();
    expect(path.resolve(updated.path)).not.toBe(path.resolve(fixture.filePath));
    expect(documentsWithResolvedPath(harness.store(), fixture.filePath)).toEqual([]);
    expect(bodyText(response)).not.toContain(fixture.secret);

    await assertNoForeignContent(
      harness,
      documentService,
      STORED_DOC_ID,
      fixture.secret,
      fixture.filePath
    );
  });

  test.each([
    ['Owner B project upload directory'],
    ['shared backend/uploads root leftover'],
    ['path outside upload roots'],
  ])('already-stored document path in the %s is not read, returned, or unlinked', async (label) => {
    const fixture = foreignCases().find((entry) => entry.label === label);
    const documentName = `p40-stored-${label.replace(/\s+/g, '-')}.txt`;
    seedStoredDocument(harness.store(), fixture.filePath, documentName);
    expect(fs.existsSync(fixture.filePath)).toBe(true);
    expect(fs.readFileSync(fixture.filePath, 'utf8')).toBe(fixture.secret);

    const spy = installFsSpy();
    let download;
    let extracted;
    let projectDocumentsResult;
    let listed;
    let deleted;
    try {
      download = await harness.request('GET', `/api/documents/download/${STORED_DOC_ID}`, {
        headers: authHeader(OWNER_A.token),
      });
      extracted = await documentService.getDocumentText(STORED_DOC_ID, {
        userId: OWNER_A.id,
        projectId: PROJECT_A_ID,
      });
      projectDocumentsResult = await documentService.getProjectDocuments(PROJECT_A_ID, {
        userId: OWNER_A.id,
      });
      listed = await harness.request('GET', `/api/documents/${PROJECT_A_ID}`, {
        headers: authHeader(OWNER_A.token),
      });
      deleted = await harness.request('DELETE', `/api/documents/${STORED_DOC_ID}`, {
        headers: authHeader(OWNER_A.token),
      });

      expect(resolvedHits(spy.reads, fixture.filePath)).toEqual([]);
      expect(resolvedHits(spy.unlinks, fixture.filePath)).toEqual([]);
    } finally {
      spy.restore();
    }

    expect(bodyText(download)).not.toContain(fixture.secret);
    expect(String(extracted || '')).not.toContain(fixture.secret);
    expect(JSON.stringify(projectDocumentsResult || [])).not.toContain(fixture.secret);
    expect(bodyText(listed)).not.toContain(fixture.secret);
    expect(bodyText(deleted)).not.toContain(fixture.secret);
    expect(fs.existsSync(fixture.filePath)).toBe(true);
    expect(fs.readFileSync(fixture.filePath, 'utf8')).toBe(fixture.secret);
  });

  test('owner A upload stored under backend/uploads/<projectA>/ remains downloadable and readable by owner A', async () => {
    const form = new FormData();
    form.append(
      'documents',
      new Blob([OWNER_A_UPLOAD_MARKER], { type: 'text/plain' }),
      'owner-a-confined.txt'
    );
    const upload = await harness.request('POST', `/api/documents/${PROJECT_A_ID}/upload`, {
      headers: authHeader(OWNER_A.token),
      formData: form,
    });
    expect(upload.status).toBe(200);
    const uploaded = upload.body && upload.body.documents && upload.body.documents[0];
    expect(uploaded).toBeTruthy();
    expect(uploaded.path).toEqual(expect.any(String));
    expect(isInsideDirectory(uploaded.path, PROJECT_A_DIR)).toBe(true);
    expect(fs.existsSync(uploaded.path)).toBe(true);

    const download = await harness.request('GET', `/api/documents/download/${uploaded.id}`, {
      headers: authHeader(OWNER_A.token),
    });
    expect(download.status).toBe(200);
    expect(bodyText(download)).toContain(OWNER_A_UPLOAD_MARKER);

    const extractedFromFile = await documentService.extractTextFromFile(uploaded.path);
    expect(String(extractedFromFile || '')).toContain(OWNER_A_UPLOAD_MARKER);

    const stored = harness.store().documents.find((doc) => doc.id === uploaded.id);
    expect(stored).toBeTruthy();
    stored.text = null;
    stored.textContent = null;
    stored.text_content = null;

    const extractedOwned = await documentService.getDocumentText(uploaded.id, {
      userId: OWNER_A.id,
      projectId: PROJECT_A_ID,
    });
    expect(String(extractedOwned || '')).toContain(OWNER_A_UPLOAD_MARKER);
  });

  test('owner B still cannot download or extract owner A documents', async () => {
    const form = new FormData();
    form.append(
      'documents',
      new Blob([OWNER_A_UPLOAD_MARKER], { type: 'text/plain' }),
      'owner-a-foreign-check.txt'
    );
    const upload = await harness.request('POST', `/api/documents/${PROJECT_A_ID}/upload`, {
      headers: authHeader(OWNER_A.token),
      formData: form,
    });
    expect(upload.status).toBe(200);
    const uploaded = upload.body && upload.body.documents && upload.body.documents[0];
    expect(uploaded && uploaded.id).toEqual(expect.any(String));

    const download = await harness.request('GET', `/api/documents/download/${uploaded.id}`, {
      headers: authHeader(OWNER_B.token),
    });
    expect(download.status).toBe(404);
    expect(bodyText(download)).not.toContain(OWNER_A_UPLOAD_MARKER);

    const fixtureDownload = await harness.request('GET', `/api/documents/download/${DOCUMENT_A_ID}`, {
      headers: authHeader(OWNER_B.token),
    });
    expect(fixtureDownload.status).toBe(404);
    expect(bodyText(fixtureDownload)).not.toContain('secret-document-a');
    expect(bodyText(fixtureDownload)).not.toContain('Owner A synthetic document');

    const extracted = await documentService.getDocumentText(uploaded.id, {
      userId: OWNER_B.id,
      projectId: PROJECT_B_ID,
    });
    expect(extracted == null || extracted === '').toBe(true);
    expect(String(extracted || '')).not.toContain(OWNER_A_UPLOAD_MARKER);

    const listed = await harness.request('GET', `/api/documents/${PROJECT_A_ID}`, {
      headers: authHeader(OWNER_B.token),
    });
    expect(listed.status).toBe(404);
    expect(bodyText(listed)).not.toContain(OWNER_A_UPLOAD_MARKER);
    expect(bodyText(listed)).not.toContain('secret-document-a');
  });
});
