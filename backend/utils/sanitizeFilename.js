'use strict';

const path = require('path');

const DEFAULT_FALLBACK = 'upload.bin';
const MAX_FILENAME_LENGTH = 180;

function hasPathTraversal(value) {
  const text = String(value || '');
  return (
    text.includes('..') ||
    text.includes('/') ||
    text.includes('\\') ||
    text.includes('\0')
  );
}

function sanitizeFilename(originalName, options = {}) {
  const fallback = options.fallback || DEFAULT_FALLBACK;
  const raw = String(originalName || '').trim();

  if (!raw) {
    return fallback;
  }

  const base = path.basename(raw.replace(/\\/g, '/'));
  const withoutTraversal = base.replace(/\.\.+/g, '.');
  const cleaned = withoutTraversal
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, MAX_FILENAME_LENGTH);

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }

  return cleaned;
}

function resolveInsideDirectory(directory, filename) {
  const safeName = sanitizeFilename(filename);
  const resolvedDir = path.resolve(directory);
  const resolvedPath = path.resolve(resolvedDir, safeName);

  if (resolvedPath !== resolvedDir && !resolvedPath.startsWith(resolvedDir + path.sep)) {
    const error = new Error('Resolved path escapes the allowed directory');
    error.code = 'PATH_ESCAPE';
    throw error;
  }

  return { filename: safeName, path: resolvedPath };
}

module.exports = {
  sanitizeFilename,
  resolveInsideDirectory,
  hasPathTraversal,
};
