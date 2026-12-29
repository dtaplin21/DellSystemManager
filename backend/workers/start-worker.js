#!/usr/bin/env node

/**
 * Automation Worker Process
 * Processes browser automation jobs from the Bull queue
 *
 * Run this as a separate process: node backend/workers/start-worker.js
 * Or use PM2: pm2 start backend/workers/start-worker.js --name automation-worker
 *
 * Recovery strategy:
 * - Once running, Redis clients reconnect indefinitely so outages recover without a restart.
 * - Worker startup retries queue initialization at most REDIS_INIT_MAX_ATTEMPTS times.
 * - Each failed startup attempt closes partial Redis clients before the next retry.
 * - After startup retries are exhausted the process exits 1.
 */

require('dotenv').config();
const AutomationWorker = require('../services/automationWorker');
const logger = require('../lib/logger');
const jobQueue = require('../services/jobQueue');

const REDIS_INIT_MAX_ATTEMPTS = 4;
const REDIS_INIT_BASE_DELAY_MS = 200;
const REDIS_INIT_MAX_DELAY_MS = 800;

let workerStarted = false;
let shuttingDown = false;
let automationWorker = null;

function sleep(ms) {
  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

function isRedisUnavailableError(error) {
  if (!error) {
    return false;
  }
  const message = String(error.message || '');
  return (
    message.includes('Redis') ||
    message.includes('REDIS_URL') ||
    message.includes('ECONNREFUSED') ||
    message.includes('connection refused') ||
    message.includes('Connection is closed') ||
    error.code === 'ECONNREFUSED'
  );
}

function backoffDelayMs(attempt) {
  return Math.min(REDIS_INIT_BASE_DELAY_MS * Math.pow(2, attempt - 1), REDIS_INIT_MAX_DELAY_MS);
}

// Finished jobs are retained for status lookups, so drop the caller's token first.
async function dropStoredAuthorization(job) {
  if (!job.data || !job.data.authorization) {
    return;
  }
  const data = { ...job.data };
  delete data.authorization;
  try {
    await job.update(data);
  } catch (error) {
    logger.warn('[Worker] Could not remove stored job authorization', {
      jobId: job.id,
      error: error.message,
    });
  }
}

async function processAutomationJob(job) {
  try {
    const result = await automationWorker.processJob(job);
    await dropStoredAuthorization(job);
    return result;
  } catch (error) {
    const maxAttempts = (job.opts && job.opts.attempts) || 1;
    if (job.attemptsMade + 1 >= maxAttempts) {
      await dropStoredAuthorization(job);
    }
    throw error;
  }
}

async function cleanupQueueAfterFailure() {
  try {
    await jobQueue.close();
  } catch (error) {
    logger.warn('[Worker] Queue cleanup after initialization failure failed', {
      error: error.message,
    });
  }
}

async function initializeJobQueueWithRetry() {
  let lastError;

  for (let attempt = 1; attempt <= REDIS_INIT_MAX_ATTEMPTS; attempt += 1) {
    try {
      await jobQueue.initialize();
      if (!jobQueue.automationQueue) {
        throw new Error('Redis job queue was not created after initialization');
      }
      await jobQueue.verifyConsumerConnections();
      return jobQueue.automationQueue;
    } catch (queueError) {
      lastError = queueError;
      logger.error('[Worker] Failed to initialize job queue. Redis may not be available.', {
        error: queueError.message,
        attempt,
        maxAttempts: REDIS_INIT_MAX_ATTEMPTS,
        hint: 'Ensure Redis is running and REDIS_URL is configured correctly.',
      });

      await cleanupQueueAfterFailure();

      if (attempt < REDIS_INIT_MAX_ATTEMPTS) {
        const delayMs = backoffDelayMs(attempt);
        logger.error('[Worker] Redis unavailable; retrying job queue initialization', {
          attempt,
          nextAttempt: attempt + 1,
          delayMs,
        });
        await sleep(delayMs);
      }
    }
  }

  throw lastError || new Error('Redis is required but unavailable');
}

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info(`[Worker] ${signal} received, shutting down gracefully...`);

  try {
    await jobQueue.close();
  } catch (error) {
    logger.error('[Worker] Queue shutdown failed', {
      error: error.message,
    });
  }

  if (automationWorker) {
    try {
      await automationWorker.close();
    } catch (error) {
      logger.error('[Worker] Automation worker close failed', {
        error: error.message,
      });
    }
  }

  process.exit(0);
}

async function startWorker() {
  if (workerStarted) {
    logger.warn('[Worker] Duplicate worker initialization ignored');
    return;
  }
  workerStarted = true;

  try {
    const automationQueue = await initializeJobQueueWithRetry();

    automationWorker = new AutomationWorker();

    try {
      automationQueue.process('browser-automation', processAutomationJob);

      automationQueue.process('form-automation', processAutomationJob);
    } catch (registrationError) {
      throw new Error(`Worker processor registration failed: ${registrationError.message}`);
    }

    automationQueue.on('completed', (job, result) => {
      logger.info('[Worker] Job completed', {
        jobId: job.id,
        result: result,
      });
    });

    automationQueue.on('failed', (job, error) => {
      logger.error('[Worker] Job failed', {
        jobId: job.id,
        error: error.message,
        attemptsMade: job.attemptsMade,
      });
    });

    automationQueue.on('stalled', job => {
      logger.warn('[Worker] Job stalled', {
        jobId: job.id,
      });
    });

    automationQueue.on('progress', (job, progress) => {
      logger.debug('[Worker] Job progress', {
        jobId: job.id,
        progress: progress,
      });
    });

    automationQueue.on('error', error => {
      logger.error('[Worker] Queue error', {
        error: error && error.message ? error.message : String(error),
      });
    });

    process.on('SIGTERM', () => {
      shutdown('SIGTERM');
    });

    process.on('SIGINT', () => {
      shutdown('SIGINT');
    });

    logger.info('[Worker] Automation worker started and ready to process jobs');
  } catch (error) {
    workerStarted = false;
    logger.error('[Worker] Failed to initialize worker', {
      error: error.message,
      stack: error.stack,
    });

    await cleanupQueueAfterFailure();

    if (isRedisUnavailableError(error)) {
      logger.error(
        '[Worker] Redis is required and unavailable after retries. Exiting with failure.'
      );
      logger.error(
        '[Worker] To fix: Ensure Redis service is running and REDIS_URL is configured correctly.'
      );
    }

    process.exit(1);
  }
}

if (require.main === module) {
  startWorker();
}

module.exports = {
  startWorker,
  initializeJobQueueWithRetry,
  shutdown,
};
