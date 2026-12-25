#!/usr/bin/env node

/**
 * Automation Worker Process
 * Processes browser automation jobs from the Bull queue
 * 
 * Run this as a separate process: node backend/workers/start-worker.js
 * Or use PM2: pm2 start backend/workers/start-worker.js --name automation-worker
 */

require('dotenv').config();
const Queue = require('bull');
const Redis = require('ioredis');
const AutomationWorker = require('../services/automationWorker');
const logger = require('../lib/logger');
const jobQueue = require('../services/jobQueue');

const REDIS_INIT_MAX_ATTEMPTS = 4;
const REDIS_INIT_BASE_DELAY_MS = 200;
const REDIS_INIT_MAX_DELAY_MS = 800;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRedisUnavailableError(error) {
  if (!error) {
    return false;
  }
  const message = String(error.message || '');
  return (
    message.includes('Redis') ||
    message.includes('ECONNREFUSED') ||
    message.includes('connection refused') ||
    message.includes('Connection is closed') ||
    error.code === 'ECONNREFUSED'
  );
}

function backoffDelayMs(attempt) {
  return Math.min(REDIS_INIT_BASE_DELAY_MS * Math.pow(2, attempt - 1), REDIS_INIT_MAX_DELAY_MS);
}

async function initializeJobQueueWithRetry() {
  let lastError;

  for (let attempt = 1; attempt <= REDIS_INIT_MAX_ATTEMPTS; attempt += 1) {
    try {
      await jobQueue.initialize();
      if (!jobQueue.automationQueue) {
        throw new Error('Redis job queue was not created after initialization');
      }
      return jobQueue.automationQueue;
    } catch (queueError) {
      lastError = queueError;
      logger.error('[Worker] Failed to initialize job queue. Redis may not be available.', {
        error: queueError.message,
        attempt,
        maxAttempts: REDIS_INIT_MAX_ATTEMPTS,
        hint: 'Ensure Redis is running and REDIS_URL is configured correctly.'
      });

      if (attempt < REDIS_INIT_MAX_ATTEMPTS) {
        const delayMs = backoffDelayMs(attempt);
        logger.error('[Worker] Redis unavailable; retrying job queue initialization', {
          attempt,
          nextAttempt: attempt + 1,
          delayMs
        });
        await sleep(delayMs);
      }
    }
  }

  throw lastError || new Error('Redis is required but unavailable');
}

// Initialize job queue and start processing
(async () => {
  try {
    const automationQueue = await initializeJobQueueWithRetry();
    
    const automationWorker = new AutomationWorker();

    // Process defect-based automation jobs
    automationQueue.process('browser-automation', async (job) => {
      return await automationWorker.processJob(job);
    });

    // Process form automation jobs
    automationQueue.process('form-automation', async (job) => {
      return await automationWorker.processJob(job);
    });

    // Set up event listeners
    automationQueue.on('completed', (job, result) => {
      logger.info('[Worker] Job completed', {
        jobId: job.id,
        result: result
      });
    });

    automationQueue.on('failed', (job, error) => {
      logger.error('[Worker] Job failed', {
        jobId: job.id,
        error: error.message,
        attemptsMade: job.attemptsMade
      });
    });

    automationQueue.on('stalled', (job) => {
      logger.warn('[Worker] Job stalled', {
        jobId: job.id
      });
    });

    automationQueue.on('progress', (job, progress) => {
      logger.debug('[Worker] Job progress', {
        jobId: job.id,
        progress: progress
      });
    });

    // Graceful shutdown
    process.on('SIGTERM', async () => {
      logger.info('[Worker] SIGTERM received, shutting down gracefully...');
      await automationQueue.close();
      await automationWorker.close();
      process.exit(0);
    });

    process.on('SIGINT', async () => {
      logger.info('[Worker] SIGINT received, shutting down gracefully...');
      await automationQueue.close();
      await automationWorker.close();
      process.exit(0);
    });

    logger.info('[Worker] Automation worker started and ready to process jobs');
  } catch (error) {
    logger.error('[Worker] Failed to initialize worker', {
      error: error.message,
      stack: error.stack
    });
    
    if (isRedisUnavailableError(error)) {
      logger.error('[Worker] Redis is required and unavailable after retries. Exiting with failure.');
      logger.error('[Worker] To fix: Ensure Redis service is running and REDIS_URL is configured correctly.');
    }

    process.exit(1);
  }
})();
