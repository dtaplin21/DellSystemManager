'use strict';

const fs = require('fs');
const path = require('path');

const UPLOAD_ROOT = path.resolve(__dirname, '../../../backend/uploads');

function projectUploadDirectory(projectId) {
  return path.resolve(UPLOAD_ROOT, String(projectId));
}

function createConfinedFixture(projectId, filename, contents) {
  const created = {
    files: [],
    dirs: [],
  };
  const uploadRootExisted = fs.existsSync(UPLOAD_ROOT);
  const projectDir = projectUploadDirectory(projectId);
  const projectDirExisted = fs.existsSync(projectDir);

  if (!uploadRootExisted) {
    fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
    created.dirs.push(UPLOAD_ROOT);
  }
  if (!projectDirExisted) {
    fs.mkdirSync(projectDir, { recursive: true });
    created.dirs.push(projectDir);
  }

  const filePath = path.join(projectDir, filename);
  if (fs.existsSync(filePath)) {
    throw new Error(`PHASE4_INTEGRITY: refused to overwrite existing confined fixture ${filePath}`);
  }
  fs.writeFileSync(filePath, contents);
  created.files.push(filePath);
  return { filePath, created, projectDir };
}

function cleanupConfinedFixture(created) {
  if (!created) {
    return;
  }
  (created.files || []).forEach((filePath) => {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  });
  const dirs = [...(created.dirs || [])].sort((a, b) => b.length - a.length);
  dirs.forEach((dirPath) => {
    if (!fs.existsSync(dirPath)) {
      return;
    }
    if (fs.readdirSync(dirPath).length === 0) {
      fs.rmdirSync(dirPath);
    }
  });
}

function mergeCreated(target, source) {
  if (!source) {
    return target;
  }
  target.files.push(...(source.files || []));
  (source.dirs || []).forEach((dirPath) => {
    if (!target.dirs.includes(dirPath)) {
      target.dirs.push(dirPath);
    }
  });
  return target;
}

module.exports = {
  UPLOAD_ROOT,
  projectUploadDirectory,
  createConfinedFixture,
  cleanupConfinedFixture,
  mergeCreated,
};
