const { validate: isUuid } = require('uuid');
const { queryWithRetry } = require('../db');
const logger = require('../lib/logger');

function extractProjectId(req) {
  const candidates = [
    req.params?.projectId,
    req.params?.id,
    req.body?.projectId,
    req.query?.projectId
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      return candidate.trim();
    }
  }

  return null;
}

function sendProjectNotFound(res) {
  return res.status(404).json({ message: 'Project not found' });
}

function mapOwnerScopedError(error, res, next) {
  if (!error) {
    return next(error);
  }

  if (error.code === 'PROJECT_NOT_FOUND' || error.status === 404 || error.message === 'Project not found') {
    return sendProjectNotFound(res);
  }

  if (error.code === 'AUTH_USER_REQUIRED' || error.status === 401) {
    return res.status(401).json({
      message: 'Access denied. No token provided.',
      code: 'NO_TOKEN'
    });
  }

  return next(error);
}

const requireProjectAccess = async (req, res, next) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({
        message: 'Access denied. No token provided.',
        code: 'NO_TOKEN'
      });
    }

    const projectId = extractProjectId(req);
    if (!projectId || !isUuid(projectId)) {
      return res.status(400).json({ message: 'Invalid project ID' });
    }

    const result = await queryWithRetry(
      `SELECT id, user_id, name, description, location, status, created_at, updated_at
       FROM projects
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [projectId, req.user.id],
      3
    );

    if (!result.rows.length) {
      return sendProjectNotFound(res);
    }

    req.project = result.rows[0];
    req.projectId = projectId;
    return next();
  } catch (error) {
    logger.error('[PROJECT ACCESS] Ownership check failed', {
      userId: req.user?.id,
      error: { message: error.message, code: error.code }
    });

    if (
      error.message?.includes('timeout') ||
      error.message?.includes('Connection terminated') ||
      error.message?.includes('ECONNREFUSED') ||
      error.message?.includes('ENOTFOUND')
    ) {
      return res.status(503).json({
        message: 'Database connection timeout. Please try again.',
        code: 'DATABASE_TIMEOUT',
        retryable: true
      });
    }

    return next(error);
  }
};

module.exports = {
  requireProjectAccess,
  extractProjectId,
  mapOwnerScopedError,
  sendProjectNotFound
};
