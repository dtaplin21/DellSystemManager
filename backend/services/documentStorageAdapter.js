'use strict';

/**
 * Document upload persistence adapter.
 *
 * Isolated non-production tests may keep a confined local adapter so Phase 2/4
 * path confinement remains valid. When NODE_ENV=production or
 * STORAGE_REQUIRE_DURABLE=1, durable storage is required and uploads fail
 * closed unless a verified disposable non-production object store is ready.
 *
 * No disposable object store is configured in this environment. Production
 * buckets and cloud credentials are never treated as a disposable store, and
 * customer uploads must not persist only to local disk.
 */

const STORAGE_UNAVAILABLE = 'STORAGE_UNAVAILABLE';

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

function requireDurable() {
  const value = String(process.env.STORAGE_REQUIRE_DURABLE || '').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

function durableStorageRequired() {
  return isProduction() || requireDurable();
}

function isLoopbackHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function looksLikeProductionObjectStore() {
  return Boolean(
    process.env.S3_BUCKET ||
      process.env.STORAGE_BUCKET ||
      process.env.AWS_ACCESS_KEY_ID ||
      process.env.AWS_SECRET_ACCESS_KEY
  );
}

/**
 * A disposable store is configured only when an explicit non-production adapter
 * points at a loopback endpoint and a disposable bucket. Generic production
 * bucket names and cloud credentials do not qualify.
 */
function disposableNonProductionObjectStoreConfigured() {
  if (looksLikeProductionObjectStore()) {
    return false;
  }

  const adapter = String(process.env.STORAGE_ADAPTER || '').trim().toLowerCase();
  if (adapter !== 'disposable' && adapter !== 'non-production-object-store') {
    return false;
  }

  const endpoint = process.env.OBJECT_STORE_ENDPOINT || process.env.STORAGE_ENDPOINT;
  const bucket = process.env.OBJECT_STORE_BUCKET || process.env.STORAGE_DISPOSABLE_BUCKET;
  if (!endpoint || !bucket) {
    return false;
  }

  try {
    const parsed = new URL(endpoint);
    return isLoopbackHost(parsed.hostname);
  } catch (error) {
    return false;
  }
}

/**
 * Live object-store writes are not implemented here. Configuration alone is
 * not enough to persist customer uploads. Until a verified disposable adapter
 * can write durably, required-durable uploads fail closed.
 */
function durableObjectStoreReady() {
  return false;
}

function localAdapterAllowed() {
  return !durableStorageRequired();
}

function storageUnavailablePayload() {
  return {
    message: 'Durable storage is required; storage unavailable. No configured durable object store.',
    code: STORAGE_UNAVAILABLE,
  };
}

function uploadPersistenceDecision() {
  if (localAdapterAllowed()) {
    return { mode: 'local-confined', allowed: true };
  }

  if (disposableNonProductionObjectStoreConfigured() && durableObjectStoreReady()) {
    return { mode: 'object-store', allowed: true };
  }

  return {
    mode: 'fail-closed',
    allowed: false,
    status: 503,
    ...storageUnavailablePayload(),
  };
}

function failClosedUploadGate(req, res, next) {
  const decision = uploadPersistenceDecision();
  if (!decision.allowed) {
    // Fail closed before multer can persist customer uploads to local disk.
    return res.status(503).json({
      message: decision.message,
      code: decision.code,
    });
  }
  return next();
}

function assertLocalDocumentPersistenceAllowed() {
  if (!localAdapterAllowed()) {
    const error = new Error(storageUnavailablePayload().message);
    error.code = STORAGE_UNAVAILABLE;
    error.status = 503;
    throw error;
  }
}

function documentObjectKey(projectId, objectName) {
  return `projects/${projectId}/documents/${objectName}`;
}

module.exports = {
  STORAGE_UNAVAILABLE,
  isProduction,
  requireDurable,
  durableStorageRequired,
  disposableNonProductionObjectStoreConfigured,
  durableObjectStoreReady,
  localAdapterAllowed,
  uploadPersistenceDecision,
  failClosedUploadGate,
  assertLocalDocumentPersistenceAllowed,
  storageUnavailablePayload,
  documentObjectKey,
};
