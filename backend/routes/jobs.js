const express = require('express');
const router = express.Router();
const logger = require('../lib/logger');
const jobQueue = require('../services/jobQueue');
const { auth } = require('../middlewares/auth');
const { requireProjectAccess } = require('../middlewares/projectAccess');
const { queryWithRetry } = require('../db');
const { findOwnedJob, findOwnedJobByRecordId } = require('../middlewares/recordAccess');

function serializeJob(dbJob, queueJob) {
  return {
    job_id: dbJob.job_id || queueJob?.id,
    status: queueJob
      ? queueJob.state === 'completed'
        ? 'completed'
        : queueJob.state === 'failed'
          ? 'failed'
          : queueJob.state === 'active'
            ? 'processing'
            : ['waiting', 'delayed', 'paused'].includes(queueJob.state)
              ? 'queued'
              : dbJob.status || 'queued'
      : dbJob.status,
    progress: queueJob?.progress || dbJob.progress || 0,
    result: queueJob?.returnvalue || dbJob.result,
    error_message: queueJob?.failedReason || dbJob.error_message,
    created_at: dbJob.created_at || (queueJob?.timestamp ? new Date(queueJob.timestamp) : null),
    started_at: dbJob.started_at || (queueJob?.processedOn ? new Date(queueJob.processedOn) : null),
    completed_at:
      dbJob.completed_at || (queueJob?.finishedOn ? new Date(queueJob.finishedOn) : null),
    asbuilt_record_id: dbJob.asbuilt_record_id,
  };
}

/**
 * GET /api/jobs/record/:recordId
 * Get job by asbuilt record ID
 */
router.get('/record/:recordId', auth, async (req, res) => {
  try {
    const { recordId } = req.params;
    const owned = await findOwnedJobByRecordId(recordId, req.user.id);

    if (!owned || owned.missing) {
      return res.status(404).json({
        success: false,
        error: 'Job not found',
        message: 'Job not found',
      });
    }

    if (!owned.job) {
      return res.json({
        success: true,
        job: null,
      });
    }

    const dbJob = owned.job;
    let queueJob = null;
    try {
      queueJob = await jobQueue.getJob(dbJob.job_id);
    } catch (err) {
      logger.debug('[JOBS] Job not found in queue, using database data', { jobId: dbJob.job_id });
    }

    res.json({
      success: true,
      job: serializeJob(dbJob, queueJob),
    });
  } catch (error) {
    logger.error('[JOBS] Error getting job by record ID', {
      recordId: req.params.recordId,
      error: error.message,
    });
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /api/jobs/project/:projectId
 * Get all jobs for a project
 */
router.get('/project/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;

    const result = await queryWithRetry(
      'SELECT * FROM automation_jobs WHERE project_id = $1 ORDER BY created_at DESC',
      [projectId],
      3
    );

    res.json({
      success: true,
      jobs: result.rows.map(row => serializeJob(row)),
    });
  } catch (error) {
    logger.error('[JOBS] Error getting jobs by project', {
      projectId: req.params.projectId,
      error: error.message,
    });
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * GET /api/jobs/:jobId
 * Get job status by job ID
 */
router.get('/:jobId', auth, async (req, res) => {
  try {
    const { jobId } = req.params;
    const owned = await findOwnedJob(jobId, req.user.id);

    if (!owned) {
      return res.status(404).json({
        success: false,
        error: 'Job not found',
        message: 'Job not found',
      });
    }

    const dbJob = owned.job;
    let queueJob = null;
    try {
      queueJob = await jobQueue.getJob(jobId);
    } catch (err) {
      logger.debug('[JOBS] Queue unavailable, using database data', { jobId });
    }

    res.json({
      success: true,
      job: serializeJob(dbJob, queueJob),
    });
  } catch (error) {
    logger.error('[JOBS] Error getting job status', {
      jobId: req.params.jobId,
      error: error.message,
    });
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * POST /api/jobs/:jobId/retry
 * Retry a failed job
 */
router.post('/:jobId/retry', auth, async (req, res) => {
  try {
    const { jobId } = req.params;
    const owned = await findOwnedJob(jobId, req.user.id);

    if (!owned) {
      return res.status(404).json({
        success: false,
        error: 'Job not found',
        message: 'Job not found',
      });
    }

    const dbJob = owned.job;

    if (dbJob.status !== 'failed') {
      return res.status(400).json({
        success: false,
        error: 'Only failed jobs can be retried',
      });
    }

    const jobResult = await jobQueue.addAutomationJob({
      project_id: dbJob.project_id,
      defect_data: dbJob.metadata?.defect_data || {},
      user_id: req.user.id,
      upload_id: dbJob.upload_id,
      asbuilt_record_id: dbJob.asbuilt_record_id,
      authorization: req.headers.authorization,
    });

    res.json({
      success: true,
      message: 'Job retry queued',
      new_job_id: jobResult.jobId,
    });
  } catch (error) {
    logger.error('[JOBS] Error retrying job', {
      jobId: req.params.jobId,
      error: error.message,
    });
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

module.exports = router;
