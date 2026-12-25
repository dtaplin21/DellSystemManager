const express = require('express');
const router = express.Router();
const { auth } = require('../middlewares/auth');
const { requireProjectAccess } = require('../middlewares/projectAccess');
const { findOwnedFormRecord } = require('../middlewares/recordAccess');
const formReviewService = require('../services/formReviewService');
const axios = require('axios');
const logger = require('../lib/logger');
const { requireFlaskAuthorization } = require('../services/flaskOutboundAuth');

async function denyUnlessOwnedRecords(recordIds, userId, res) {
  for (const recordId of recordIds) {
    const owned = await findOwnedFormRecord(recordId, userId);
    if (!owned) {
      res.status(404).json({
        success: false,
        error: 'Form not found',
        message: 'Form not found',
      });
      return false;
    }
  }
  return true;
}

async function runAiReview(recordId, userId, authorizationHeader) {
  const owned = await findOwnedFormRecord(recordId, userId);
  if (!owned) {
    const error = new Error('Form not found');
    error.status = 404;
    throw error;
  }

  const form = owned.record;
  const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:5001';
  const aiResponse = await axios.post(
    `${aiServiceUrl}/api/automate-from-form`,
    {
      form_record: form,
      project_id: form.project_id || form.projectId,
      user_id: userId,
      item_type: form.domain === 'panel_placement' ? 'panel' :
                 form.domain === 'repairs' ? 'patch' :
                 form.domain === 'destructive' ? 'destructive_test' : null
    },
    {
      timeout: 300000,
      headers: requireFlaskAuthorization({
        authorizationHeader,
        userId,
      }),
    }
  );

  return { form, aiReview: aiResponse.data };
}

/**
 * @route POST /api/forms/bulk-approve
 * @desc Bulk approve forms
 * @access Private
 */
router.post('/bulk-approve', auth, async (req, res) => {
  try {
    const { recordIds, notes } = req.body;
    const userId = req.user.id;

    if (!recordIds || !Array.isArray(recordIds) || recordIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'recordIds array is required'
      });
    }

    const allowed = await denyUnlessOwnedRecords(recordIds, userId, res);
    if (!allowed) {
      return;
    }

    const result = await formReviewService.bulkApprove(
      recordIds,
      userId,
      notes,
      req.headers.authorization
    );

    res.json({
      success: true,
      ...result,
      message: `${result.approved} forms approved successfully`
    });
  } catch (error) {
    logger.error('[FORMS] Error bulk approving forms', { message: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to bulk approve forms',
      message: error.message
    });
  }
});

/**
 * @route POST /api/forms/bulk-reject
 * @desc Bulk reject forms
 * @access Private
 */
router.post('/bulk-reject', auth, async (req, res) => {
  try {
    const { recordIds, reason, notes } = req.body;
    const userId = req.user.id;

    if (!recordIds || !Array.isArray(recordIds) || recordIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'recordIds array is required'
      });
    }

    if (!reason) {
      return res.status(400).json({
        success: false,
        error: 'Rejection reason is required'
      });
    }

    const allowed = await denyUnlessOwnedRecords(recordIds, userId, res);
    if (!allowed) {
      return;
    }

    const result = await formReviewService.bulkReject(recordIds, userId, reason, notes);

    res.json({
      success: true,
      ...result,
      message: `${result.rejected} forms rejected successfully`
    });
  } catch (error) {
    logger.error('[FORMS] Error bulk rejecting forms', { message: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to bulk reject forms',
      message: error.message
    });
  }
});

/**
 * @route GET /api/forms/:projectId/stats
 * @desc Get form statistics for a project
 * @access Private
 */
router.get('/:projectId/stats', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { source = 'mobile' } = req.query;

    const stats = await formReviewService.getFormStats(projectId, source);

    res.json({
      success: true,
      stats
    });
  } catch (error) {
    logger.error('[FORMS] Error fetching stats', { message: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to fetch form statistics',
      message: error.message
    });
  }
});

/**
 * @route GET /api/forms/:projectId/pending
 * @desc Get pending forms count
 * @access Private
 */
router.get('/:projectId/pending', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { source = 'mobile' } = req.query;

    const count = await formReviewService.getPendingCount(projectId, source);

    res.json({
      success: true,
      count
    });
  } catch (error) {
    logger.error('[FORMS] Error fetching pending count', { message: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to fetch pending count',
      message: error.message
    });
  }
});

/**
 * @route GET /api/forms/:projectId
 * @desc Get forms for a project with pagination and filters
 * @access Private
 */
router.get('/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const {
      status = 'all',
      source = 'mobile',
      domain = 'all',
      limit = 50,
      offset = 0,
      search
    } = req.query;

    const forms = await formReviewService.getForms(projectId, {
      status,
      source,
      domain,
      limit: parseInt(limit, 10),
      offset: parseInt(offset, 10),
      search
    });

    res.json({
      success: true,
      forms,
      pagination: {
        limit: parseInt(limit, 10),
        offset: parseInt(offset, 10),
        count: forms.length
      }
    });
  } catch (error) {
    logger.error('[FORMS] Error fetching forms', { message: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to fetch forms',
      message: error.message
    });
  }
});

/**
 * @route POST /api/forms/:recordId/approve
 * @desc Approve a form
 * @access Private
 */
router.post('/:recordId/approve', auth, async (req, res) => {
  try {
    const { recordId } = req.params;
    const { notes } = req.body;
    const userId = req.user.id;

    const owned = await findOwnedFormRecord(recordId, userId);
    if (!owned) {
      return res.status(404).json({
        success: false,
        error: 'Form not found',
        message: 'Form not found'
      });
    }

    const form = await formReviewService.approveForm(
      recordId,
      userId,
      notes,
      req.headers.authorization
    );

    res.json({
      success: true,
      form,
      message: 'Form approved successfully'
    });
  } catch (error) {
    logger.error('[FORMS] Error approving form', { message: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to approve form',
      message: error.message
    });
  }
});

/**
 * @route POST /api/forms/:recordId/reject
 * @desc Reject a form
 * @access Private
 */
router.post('/:recordId/reject', auth, async (req, res) => {
  try {
    const { recordId } = req.params;
    const { reason, notes } = req.body;
    const userId = req.user.id;

    if (!reason) {
      return res.status(400).json({
        success: false,
        error: 'Rejection reason is required'
      });
    }

    const owned = await findOwnedFormRecord(recordId, userId);
    if (!owned) {
      return res.status(404).json({
        success: false,
        error: 'Form not found',
        message: 'Form not found'
      });
    }

    const form = await formReviewService.rejectForm(recordId, userId, reason, notes);

    res.json({
      success: true,
      form,
      message: 'Form rejected successfully'
    });
  } catch (error) {
    logger.error('[FORMS] Error rejecting form', { message: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to reject form',
      message: error.message
    });
  }
});

/**
 * @route POST /api/forms/:recordId/ai-review
 * @desc Trigger AI review workflow for a form
 * @access Private
 */
router.post('/:recordId/ai-review', auth, async (req, res) => {
  try {
    const { recordId } = req.params;
    const userId = req.user.id;

    const owned = await findOwnedFormRecord(recordId, userId);
    if (!owned) {
      return res.status(404).json({
        success: false,
        error: 'Form not found',
        message: 'Form not found'
      });
    }

    try {
      const { aiReview } = await runAiReview(recordId, userId, req.headers.authorization);
      res.json({
        success: true,
        ai_review: aiReview,
        message: 'AI review workflow completed'
      });
    } catch (aiError) {
      if (aiError.status === 404) {
        return res.status(404).json({
          success: false,
          error: 'Form not found',
          message: 'Form not found'
        });
      }

      logger.error(`[FORMS] AI review failed for form ${recordId}`, {
        error: aiError.message
      });

      res.status(500).json({
        success: false,
        error: 'AI review workflow failed',
        message: aiError.message
      });
    }
  } catch (error) {
    logger.error('[FORMS] Error triggering AI review', { message: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to trigger AI review',
      message: error.message
    });
  }
});

/**
 * @route POST /api/forms/:recordId/auto-approve
 * @desc Auto-approve form after AI review (if confidence threshold met)
 * @access Private
 */
router.post('/:recordId/auto-approve', auth, async (req, res) => {
  try {
    const { recordId } = req.params;
    const { confidence_threshold = 0.8 } = req.body;
    const userId = req.user.id;

    const owned = await findOwnedFormRecord(recordId, userId);
    if (!owned) {
      return res.status(404).json({
        success: false,
        error: 'Form not found',
        message: 'Form not found'
      });
    }

    const { aiReview } = await runAiReview(recordId, userId, req.headers.authorization);
    if (!aiReview || aiReview.success === false) {
      return res.status(400).json({
        success: false,
        error: 'AI review failed, cannot auto-approve'
      });
    }

    const placement = aiReview.placement || {};
    const confidence = placement.confidence || 0;

    if (confidence < confidence_threshold) {
      return res.json({
        success: false,
        auto_approved: false,
        reason: `Confidence score ${confidence} below threshold ${confidence_threshold}`,
        ai_review: aiReview
      });
    }

    const approvedForm = await formReviewService.approveForm(
      recordId,
      userId,
      `Auto-approved by AI review (confidence: ${confidence})`,
      req.headers.authorization
    );

    res.json({
      success: true,
      auto_approved: true,
      form: approvedForm,
      ai_review: aiReview,
      message: `Form auto-approved with ${(confidence * 100).toFixed(1)}% confidence`
    });
  } catch (error) {
    logger.error('[FORMS] Error in auto-approve', { message: error.message });
    res.status(500).json({
      success: false,
      error: 'Failed to auto-approve form',
      message: error.message
    });
  }
});

module.exports = router;
