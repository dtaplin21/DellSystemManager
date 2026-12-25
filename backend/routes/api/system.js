const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { isOpenAIConfigured } = require('../../services/ai-connector');
const { auth } = require('../../middlewares/auth');
const logger = require('../../lib/logger');

const orchestratorManifestPath = path.join(
  __dirname,
  '../../..',
  'ai_service',
  'orchestrator_manifest.json'
);

const loadOrchestratorManifest = () => {
  try {
    const raw = fs.readFileSync(orchestratorManifestPath, 'utf-8');
    return JSON.parse(raw);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      logger.warn('Unable to load orchestrator manifest', { message: error.message });
    }
    return null;
  }
};

function requireAdmin(req, res, next) {
  if (!req.user || !(req.user.isAdmin || req.user.is_admin)) {
    return res.status(403).json({ message: 'Admin access required' });
  }
  return next();
}

/**
 * @route GET /api/system/health
 * @desc Health check endpoint
 * @access Public
 */
router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

/**
 * @route GET /api/system/db-test
 * @desc Boolean database health result for administrators
 * @access Private admin
 */
router.get('/db-test', auth, requireAdmin, async (req, res) => {
  try {
    const { pool } = require('../../db');
    const client = await pool.connect();
    try {
      await client.query('SELECT 1 as test');
    } finally {
      client.release();
    }

    return res.status(200).json({
      ok: true,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('[DB-TEST] Database health check failed', {
      error: { message: error.message, code: error.code }
    });
    return res.status(503).json({
      ok: false,
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * @route GET /api/system/migrations
 * @desc Get database migration status
 * @access Private admin
 */
router.get('/migrations', auth, requireAdmin, async (req, res) => {
  try {
    const { getMigrationStatus } = require('../../db');
    const status = await getMigrationStatus();
    res.json({
      total: status.total,
      applied: status.applied,
      pending: status.pending,
      failed: status.failed,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error getting migration status', { message: error.message });
    res.status(500).json({
      error: 'Failed to get migration status'
    });
  }
});

/**
 * @route GET /api/system/services
 * @desc Get system services status
 * @access Private
 */
router.get('/services', auth, async (req, res) => {
  try {
    const services = {
      ai: {
        openai: isOpenAIConfigured(),
        orchestrator: {
          available: false,
          capabilities: {},
          workflows: [],
          generatedAt: null
        },
      },
      payment: {
        stripe: !!process.env.STRIPE_SECRET_KEY,
      },
      auth: {
        firebase: !!(process.env.VITE_FIREBASE_API_KEY &&
                     process.env.VITE_FIREBASE_PROJECT_ID &&
                      process.env.VITE_FIREBASE_APP_ID),
      }
    };

    const orchestratorManifest = loadOrchestratorManifest();
    if (orchestratorManifest?.manifest) {
      services.ai.orchestrator = {
        available: true,
        capabilities: orchestratorManifest.manifest.capabilities || {},
        workflows: orchestratorManifest.manifest.workflows || [],
        generatedAt: orchestratorManifest.generatedAt || null
      };
    }

    res.json({
      services,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Error getting service status', { message: error.message });
    res.status(500).json({ error: 'Failed to get service status' });
  }
});

module.exports = router;
