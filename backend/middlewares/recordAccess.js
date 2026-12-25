'use strict';

const { queryWithRetry, db } = require('../db');
const { documents } = require('../db/schema');
const { eq, and } = require('drizzle-orm');
const logger = require('../lib/logger');

function sendNotFound(res, message = 'Not found') {
  return res.status(404).json({ message });
}

async function findOwnedProject(projectId, userId) {
  if (!projectId || !userId) {
    return null;
  }

  const result = await queryWithRetry(
    `SELECT id, user_id, name, description, location, status, created_at, updated_at
     FROM projects
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [projectId, userId],
    3
  );

  return result.rows[0] || null;
}

async function findFormRecord(recordId) {
  if (!recordId) {
    return null;
  }

  const result = await queryWithRetry(
    `SELECT *
     FROM asbuilt_records
     WHERE id = $1
     LIMIT 1`,
    [recordId],
    3
  );

  return result.rows[0] || null;
}

async function findProjectDocument(documentId, projectId) {
  if (!documentId || !projectId) {
    return null;
  }

  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.projectId, projectId)));

  const document = (rows || []).find((row) => row.id === documentId) || null;
  if (!document) {
    return null;
  }

  const documentProjectId = document.projectId || document.project_id;
  if (documentProjectId !== projectId) {
    return null;
  }

  return document;
}

async function findOwnedDocument(documentId, userId) {
  if (!documentId || !userId) {
    return null;
  }

  const rows = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId));

  const document = (rows || []).find((row) => row.id === documentId) || null;
  if (!document) {
    return null;
  }

  const project = await findOwnedProject(document.project_id || document.projectId, userId);
  if (!project) {
    return null;
  }

  return { document, project };
}

async function findOwnedFormRecord(recordId, userId) {
  const record = await findFormRecord(recordId);
  if (!record) {
    return null;
  }

  const projectId = record.project_id || record.projectId;
  const project = await findOwnedProject(projectId, userId);
  if (!project) {
    return null;
  }

  return { record, project };
}

async function findJobById(jobId) {
  if (!jobId) {
    return null;
  }

  const result = await queryWithRetry(
    `SELECT *
     FROM automation_jobs
     WHERE job_id = $1
     LIMIT 1`,
    [jobId],
    3
  );

  return result.rows[0] || null;
}

async function findOwnedJob(jobId, userId) {
  const job = await findJobById(jobId);
  if (!job) {
    return null;
  }

  const project = await findOwnedProject(job.project_id || job.projectId, userId);
  if (!project) {
    return null;
  }

  return { job, project };
}

async function findOwnedJobByRecordId(recordId, userId) {
  const result = await queryWithRetry(
    `SELECT *
     FROM automation_jobs
     WHERE asbuilt_record_id = $1
     ORDER BY created_at DESC
     LIMIT 1`,
    [recordId],
    3
  );

  const job = result.rows[0] || null;
  if (!job) {
    const form = await findOwnedFormRecord(recordId, userId);
    if (!form) {
      return { missing: true };
    }
    return { job: null, project: form.project };
  }

  const project = await findOwnedProject(job.project_id || job.projectId, userId);
  if (!project) {
    return { missing: true };
  }

  return { job, project };
}

function requireOwnedFormRecord(paramName = 'recordId') {
  return async (req, res, next) => {
    try {
      if (!req.user || !req.user.id) {
        return res.status(401).json({
          message: 'Access denied. No token provided.',
          code: 'NO_TOKEN',
        });
      }

      const recordId = req.params?.[paramName] || req.body?.recordId;
      const owned = await findOwnedFormRecord(recordId, req.user.id);
      if (!owned) {
        return sendNotFound(res, 'Form not found');
      }

      req.formRecord = owned.record;
      req.project = owned.project;
      req.projectId = owned.project.id;
      return next();
    } catch (error) {
      logger.error('[RECORD ACCESS] Form ownership check failed', {
        userId: req.user?.id,
        error: { message: error.message, code: error.code },
      });
      return next(error);
    }
  };
}

module.exports = {
  findOwnedProject,
  findFormRecord,
  findOwnedFormRecord,
  findProjectDocument,
  findOwnedDocument,
  findJobById,
  findOwnedJob,
  findOwnedJobByRecordId,
  requireOwnedFormRecord,
  sendNotFound,
};
