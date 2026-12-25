const express = require('express');
const router = express.Router();
const PanelLinkingService = require('../services/panelLinkingService');
const { auth } = require('../middlewares/auth');
const { requireProjectAccess } = require('../middlewares/projectAccess');
const { db } = require('../db');
const { documents } = require('../db/schema');
const { eq } = require('drizzle-orm');

const panelLinkingService = new PanelLinkingService();

async function documentBelongsToProject(documentId, projectId) {
  const rows = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId));

  const document = (rows || []).find((row) => row.id === documentId);
  if (!document) {
    return false;
  }

  const documentProjectId = document.projectId || document.project_id;
  return documentProjectId === projectId;
}

/**
 * @route POST /api/document-processing/process-document
 * @desc Process a specific document and link data to panels
 * @access Private
 */
router.post('/process-document', auth, requireProjectAccess, async (req, res) => {
  try {
    const { documentId, projectId } = req.body;
    const userId = req.user.id;

    if (!documentId || !projectId) {
      return res.status(400).json({
        error: 'Missing required parameters',
        message: 'documentId and projectId are required'
      });
    }

    const belongs = await documentBelongsToProject(documentId, projectId);
    if (!belongs) {
      return res.status(404).json({
        error: 'Document not found',
        message: 'Document not found'
      });
    }

    const result = await panelLinkingService.processDocument({ id: documentId }, projectId, userId);

    res.json(result);
  } catch (error) {
    console.error('Document processing error:', error);
    res.status(500).json({
      error: 'Document processing failed',
      message: error.message
    });
  }
});

/**
 * @route POST /api/document-processing/process-all
 * @desc Process all documents for a project and link data to panels
 * @access Private
 */
router.post('/process-all', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.body;
    const userId = req.user.id;

    if (!projectId) {
      return res.status(400).json({
        error: 'Missing required parameters',
        message: 'projectId is required'
      });
    }

    const result = await panelLinkingService.processDocumentsForProject(projectId, userId);

    res.json(result);
  } catch (error) {
    console.error('Document processing error:', error);
    res.status(500).json({
      error: 'Document processing failed',
      message: error.message
    });
  }
});

/**
 * @route GET /api/document-processing/status/:projectId
 * @desc Get processing status for a project
 * @access Private
 */
router.get('/status/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;

    const result = await panelLinkingService.getProcessingStatus(projectId);
    res.json(result);
  } catch (error) {
    console.error('Status check error:', error);
    res.status(500).json({
      error: 'Status check failed',
      message: error.message
    });
  }
});

/**
 * @route POST /api/document-processing/create-test-data
 * @desc Create test as-built data for demonstration
 * @access Private
 */
router.post('/create-test-data', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.body;
    const userId = req.user.id;

    if (!projectId) {
      return res.status(400).json({
        error: 'Missing required parameters',
        message: 'projectId is required'
      });
    }

    const recordsCreated = await panelLinkingService.createTestAsbuiltData(projectId, userId);

    res.json({
      success: true,
      projectId,
      recordsCreated,
      message: `Created ${recordsCreated} test as-built records`
    });
  } catch (error) {
    console.error('Test data creation error:', error);
    res.status(500).json({
      error: 'Test data creation failed',
      message: error.message
    });
  }
});

module.exports = router;
