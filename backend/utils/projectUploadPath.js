'use strict';

const fs = require('fs');
const path = require('path');

const UPLOAD_ROOT = path.resolve(__dirname, '../uploads');

function safeProjectDirectoryName(projectId) {
  if (projectId == null) {
    return null;
  }
  const value = String(projectId).trim();
  if (
    !value ||
    value.includes('/') ||
    value.includes('\\') ||
    value.includes('..') ||
    value.includes('\0')
  ) {
    return null;
  }
  return value;
}

function projectUploadDirectory(projectId) {
  const safeProjectId = safeProjectDirectoryName(projectId);
  if (!safeProjectId) {
    return null;
  }

  const projectDir = path.resolve(UPLOAD_ROOT, safeProjectId);
  if (projectDir === UPLOAD_ROOT || !projectDir.startsWith(UPLOAD_ROOT + path.sep)) {
    return null;
  }
  return projectDir;
}

function isPathInsideDirectory(candidate, directory) {
  return Boolean(
    candidate &&
      directory &&
      candidate !== directory &&
      candidate.startsWith(directory + path.sep)
  );
}

function realProjectUploadDirectory(projectDir) {
  if (!projectDir) {
    return null;
  }
  try {
    if (fs.existsSync(projectDir)) {
      return fs.realpathSync(projectDir);
    }
  } catch (error) {
    return null;
  }
  return projectDir;
}

/**
 * Resolve a caller- or record-supplied document path only when it stays inside
 * the owned project's upload directory after real-path resolution.
 * Returns the confined real path, or null when the path must not be used.
 */
function confineDocumentPath(projectId, filePath) {
  const projectDir = projectUploadDirectory(projectId);
  if (!projectDir) {
    return null;
  }
  if (typeof filePath !== 'string' || filePath.trim() === '' || filePath.includes('\0')) {
    return null;
  }

  let resolvedCandidate;
  try {
    resolvedCandidate = path.resolve(filePath);
  } catch (error) {
    return null;
  }

  const realProjectDir = realProjectUploadDirectory(projectDir);
  if (!realProjectDir) {
    return null;
  }

  const lexicallyInside =
    isPathInsideDirectory(resolvedCandidate, projectDir) ||
    isPathInsideDirectory(resolvedCandidate, realProjectDir);
  if (!lexicallyInside) {
    return null;
  }

  let candidate = resolvedCandidate;
  try {
    if (fs.existsSync(resolvedCandidate)) {
      candidate = fs.realpathSync(resolvedCandidate);
    } else {
      const parent = path.dirname(resolvedCandidate);
      if (fs.existsSync(parent)) {
        candidate = path.resolve(fs.realpathSync(parent), path.basename(resolvedCandidate));
      }
    }
  } catch (error) {
    return null;
  }

  if (!isPathInsideDirectory(candidate, realProjectDir)) {
    return null;
  }

  return candidate;
}

module.exports = {
  UPLOAD_ROOT,
  projectUploadDirectory,
  confineDocumentPath,
};
