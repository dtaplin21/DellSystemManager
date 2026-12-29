const Queue = require('bull');
const Redis = require('ioredis');
const logger = require('../lib/logger');
const {
  resolveRedisConnectionConfig,
  mergeBullRedisOptions,
  sanitizeRedisConfigForLog,
} = require('../config/redisConnection');

const RECOVERY_BASE_DELAY_MS = 1000;
const RECOVERY_MAX_DELAY_MS = 30000;
const ERROR_LOG_INTERVAL_MS = 10000;
const COMPLETED_JOB_RETENTION = { age: 24 * 3600, count: 1000 };
const FAILED_JOB_RETENTION = { age: 7 * 24 * 3600, count: 1000 };

const outageClients = new WeakSet();

function redisUnavailableError(message) {
  const error = new Error(message);
  error.code = 'REDIS_UNAVAILABLE';
  error.status = 503;
  return error;
}

/**
 * Job Queue Service
 * Manages browser automation jobs using Bull queue with Redis
 */
class JobQueueService {
  constructor() {
    this.redisConfig = null;
    this.automationQueue = null;
    this.redisClient = null;
    this.subscriberClient = null;
    this.bclientClient = null;
    this.extraRedisClients = [];
    this.initializePromise = null;
    this.connectTimeoutHandle = null;
    this.recoveryHandle = null;
    this.recoveryEnabled = false;
    this.recoveryAttempt = 0;
    this.readyWaitMs = 2000;
  }

  /**
   * Get Redis configuration from environment variables
   */
  getRedisConfig() {
    return resolveRedisConnectionConfig();
  }

  /**
   * Merge Bull redisOpts with the service Redis config.
   * Subscriber and bclient connections require Bull's blocking/subscribe options.
   * Bull destination defaults must never replace the authoritative Redis host.
   */
  mergeBullRedisOptions(type, redisOpts) {
    const authoritative = this.redisConfig || this.getRedisConfig();
    return mergeBullRedisOptions(authoritative, type, redisOpts);
  }

  /**
   * Attach a connection error handler without logging Redis URLs or credentials.
   */
  attachRedisClientLogging(client, role) {
    if (!client || typeof client.on !== 'function') {
      return;
    }

    let lastLoggedAt = 0;
    client.on('ready', () => {
      lastLoggedAt = 0;
      outageClients.delete(client);
    });

    client.on('error', error => {
      outageClients.add(client);
      // Reconnects continue for the whole outage, so cap how often they are logged.
      const now = Date.now();
      if (lastLoggedAt && now - lastLoggedAt < ERROR_LOG_INTERVAL_MS) {
        return;
      }
      lastLoggedAt = now;
      logger.error('[JobQueue] Redis connection error', {
        role,
        error: error.message,
        code: error.code,
        errno: error.errno,
        syscall: error.syscall,
      });
    });
  }

  clearConnectTimeout() {
    if (this.connectTimeoutHandle) {
      clearTimeout(this.connectTimeoutHandle);
      this.connectTimeoutHandle = null;
    }
  }

  /**
   * Create a dedicated Redis connection for Bull subscriber or bclient roles.
   * The shared this.redisClient is reserved for PING, enqueue, and job reads.
   */
  createDedicatedRedisClient(type, redisOpts) {
    const mergedOptions = this.mergeBullRedisOptions(type, redisOpts);
    const dedicatedClient = new Redis(mergedOptions);

    this.attachRedisClientLogging(dedicatedClient, type);
    this.extraRedisClients.push(dedicatedClient);
    return dedicatedClient;
  }

  /**
   * Quit a Redis client created for Bull, ignoring already-closed sockets.
   */
  async quitRedisClient(client) {
    if (!client || typeof client.quit !== 'function') {
      return;
    }

    // QUIT would queue forever on a client that is still reconnecting.
    if (client.status === 'end') {
      return;
    }
    if (client.status && client.status !== 'ready' && typeof client.disconnect === 'function') {
      client.disconnect();
      return;
    }

    try {
      await client.quit();
    } catch (error) {
      try {
        if (typeof client.disconnect === 'function') {
          client.disconnect();
        }
      } catch (disconnectError) {
        logger.warn('[JobQueue] Redis client disconnect failed', {
          error: disconnectError.message,
        });
      }
      logger.warn('[JobQueue] Redis client quit failed', {
        error: error.message,
      });
    }
  }

  async cleanupPartialInitialization() {
    this.clearConnectTimeout();

    const queue = this.automationQueue;
    this.automationQueue = null;
    if (queue && typeof queue.close === 'function') {
      const clients = [this.redisClient, ...this.extraRedisClients].filter(Boolean);
      const unavailable = clients.some(
        client =>
          outageClients.has(client) || ['reconnecting', 'close', 'end'].includes(client.status)
      );
      if (unavailable) {
        // Without Redis, Bull's graceful close waits on commands that never settle.
        clients.forEach(client => {
          if (typeof client.disconnect === 'function') {
            client.disconnect();
          }
        });
      }
      try {
        // close(true) disconnects the blocking client so BRPOPLPUSH cannot stall shutdown.
        await queue.close(true);
      } catch (error) {
        logger.warn('[JobQueue] Queue close failed during cleanup', {
          error: error.message,
        });
      }
    }

    const extraClients = Array.isArray(this.extraRedisClients)
      ? this.extraRedisClients.slice()
      : [];
    this.extraRedisClients = [];
    this.subscriberClient = null;
    this.bclientClient = null;

    for (const extraClient of extraClients) {
      await this.quitRedisClient(extraClient);
    }

    if (this.redisClient) {
      const primary = this.redisClient;
      this.redisClient = null;
      await this.quitRedisClient(primary);
    }
  }

  async pingClient(client, role) {
    if (!client || typeof client.ping !== 'function') {
      throw new Error(`Redis ${role} connection is not available`);
    }

    if (client.status === 'wait' && typeof client.connect === 'function') {
      await client.connect();
    }

    const result = await client.ping();
    if (result !== 'PONG') {
      throw new Error(`Redis ${role} PING failed - unexpected response`);
    }
    return result;
  }

  /**
   * Verify primary, subscriber, and blocking connections before reporting ready.
   */
  async verifyConsumerConnections() {
    if (!this.automationQueue) {
      throw new Error('Job queue not initialized');
    }

    const queue = this.automationQueue;
    const client = queue.client || this.redisClient;
    const subscriber = queue.eclient || this.subscriberClient;
    const bclient = queue.bclient || this.bclientClient;

    await this.pingClient(client, 'client');
    await this.pingClient(subscriber, 'subscriber');
    await this.pingClient(bclient, 'bclient');

    return true;
  }

  /**
   * Initialize the job queue
   */
  async initialize() {
    if (this.automationQueue && this.redisClient) {
      return this.automationQueue;
    }
    if (this.initializePromise) {
      return this.initializePromise;
    }

    this.initializePromise = this.initializeInternal()
      .then(queue => {
        this.stopRecovery();
        return queue;
      })
      .catch(async error => {
        await this.cleanupPartialInitialization();
        throw error;
      })
      .finally(() => {
        this.initializePromise = null;
      });

    return this.initializePromise;
  }

  /**
   * Keep retrying initialization in the background until Redis comes back.
   * Invalid or missing Redis configuration is not retried.
   */
  startRecovery() {
    if (this.recoveryEnabled || this.automationQueue) {
      return false;
    }

    try {
      this.getRedisConfig();
    } catch (error) {
      logger.warn('[JobQueue] Not retrying initialization because Redis is not configured', {
        error: error.message,
      });
      return false;
    }

    this.recoveryEnabled = true;
    this.recoveryAttempt = 0;
    this.scheduleRecovery();
    return true;
  }

  scheduleRecovery() {
    if (!this.recoveryEnabled || this.recoveryHandle) {
      return;
    }

    const delayMs = Math.min(
      RECOVERY_BASE_DELAY_MS * 2 ** this.recoveryAttempt,
      RECOVERY_MAX_DELAY_MS
    );
    this.recoveryAttempt += 1;
    this.recoveryHandle = setTimeout(async () => {
      this.recoveryHandle = null;
      if (!this.recoveryEnabled) {
        return;
      }
      try {
        await this.initialize();
        logger.info('[JobQueue] Redis recovered; job queue is available');
      } catch (error) {
        this.scheduleRecovery();
      }
    }, delayMs);
    this.recoveryHandle.unref();
  }

  stopRecovery() {
    if (this.recoveryHandle) {
      clearTimeout(this.recoveryHandle);
      this.recoveryHandle = null;
    }
    this.recoveryEnabled = false;
    this.recoveryAttempt = 0;
  }

  waitForRedisReady(client) {
    if (client.status === 'ready') {
      return Promise.resolve();
    }

    if (
      (client.status === 'end' || client.status === 'wait') &&
      typeof client.connect === 'function'
    ) {
      client.connect().catch(() => {});
    }

    return new Promise((resolve, reject) => {
      const onReady = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        client.removeListener('ready', onReady);
        reject(redisUnavailableError('Redis is unavailable; the job queue is reconnecting'));
      }, this.readyWaitMs);
      client.once('ready', onReady);
    });
  }

  /**
   * Return a usable queue, initializing it on demand after an outage.
   */
  async getReadyQueue() {
    if (!this.automationQueue) {
      try {
        await this.initialize();
      } catch (error) {
        this.startRecovery();
        throw redisUnavailableError(`Redis is unavailable: ${error.message}`);
      }
    }

    if (this.redisClient) {
      await this.waitForRedisReady(this.redisClient);
    }

    if (!this.automationQueue) {
      throw redisUnavailableError('Job queue was closed');
    }
    return this.automationQueue;
  }

  async initializeInternal() {
    this.redisConfig = this.getRedisConfig();

    const dns = require('dns');
    const hostname = this.redisConfig.host;

    logger.info('[JobQueue] Testing DNS resolution', { hostname });

    try {
      await new Promise((resolve, reject) => {
        dns.lookup(hostname, (err, address, family) => {
          if (err) {
            logger.error('[JobQueue] DNS lookup failed', {
              hostname,
              error: err.message,
              code: err.code,
              hint: 'DNS resolution failed - check if Redis service is accessible and services are in the same region',
            });
            reject(err);
          } else {
            logger.info('[JobQueue] DNS resolved successfully', {
              hostname,
              address,
              family: family === 4 ? 'IPv4' : 'IPv6',
            });
            resolve();
          }
        });
      });
    } catch (dnsError) {
      logger.warn('[JobQueue] DNS resolution failed, continuing with connection attempt', {
        hostname,
        error: dnsError.message,
      });
    }

    logger.info(
      '[JobQueue] Initializing Redis connection',
      sanitizeRedisConfigForLog(this.redisConfig)
    );

    this.redisClient = new Redis(this.redisConfig);
    this.attachRedisClientLogging(this.redisClient, 'client');

    this.redisClient.on('connect', () => {
      logger.info('[JobQueue] Redis connected');
    });

    this.redisClient.on('ready', () => {
      logger.info('[JobQueue] Redis ready');
    });

    this.redisClient.on('close', () => {
      logger.warn('[JobQueue] Redis connection closed');
    });

    const connectPromise = this.pingClient(this.redisClient, 'client')
      .then(result => {
        logger.info('[JobQueue] Redis connection verified with PING');
        return result;
      })
      .catch(error => {
        logger.error('[JobQueue] Failed to connect to Redis', {
          error: error.message,
          code: error.code,
          errno: error.errno,
          syscall: error.syscall,
          ...sanitizeRedisConfigForLog(this.redisConfig),
          hint:
            error.code === 'ECONNREFUSED'
              ? 'Connection refused - ensure Redis and Worker services are in the same region (Oregon)'
              : undefined,
        });
        throw error;
      });

    const timeoutPromise = new Promise((_, reject) => {
      this.connectTimeoutHandle = setTimeout(() => {
        reject(new Error('Redis connection timeout after 5 seconds'));
      }, 5000);
    });

    // The client reconnects indefinitely, so fail this probe on the first error.
    // Callers decide whether to retry initialization.
    const probeClient = this.redisClient;
    let onProbeError;
    const failurePromise = new Promise((_, reject) => {
      onProbeError = reject;
      probeClient.on('error', onProbeError);
    });

    try {
      await Promise.race([connectPromise, timeoutPromise, failurePromise]);
    } finally {
      this.clearConnectTimeout();
      if (typeof probeClient.removeListener === 'function') {
        probeClient.removeListener('error', onProbeError);
      }
    }

    const bullRedisOptions = this.mergeBullRedisOptions('client', {});

    this.automationQueue = new Queue('browser-automation', {
      redis: bullRedisOptions,
      createClient: (type, redisOpts) => {
        if (type === 'subscriber') {
          this.subscriberClient = this.createDedicatedRedisClient('subscriber', redisOpts);
          return this.subscriberClient;
        }

        if (type === 'bclient') {
          this.bclientClient = this.createDedicatedRedisClient('bclient', redisOpts);
          return this.bclientClient;
        }

        return this.redisClient;
      },
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: COMPLETED_JOB_RETENTION,
        removeOnFail: FAILED_JOB_RETENTION,
      },
    });

    this.setupEventListeners();

    logger.info('[JobQueue] Initialized browser automation queue', {
      redisHost: this.redisConfig.host || null,
      redisPort: this.redisConfig.port,
    });

    return this.automationQueue;
  }

  /**
   * Set up queue event listeners for monitoring
   */
  setupEventListeners() {
    if (!this.automationQueue) {
      return;
    }

    this.automationQueue.on('completed', (job, result) => {
      logger.info('[JobQueue] Job completed', {
        jobId: job.id,
        result: result,
      });
    });

    this.automationQueue.on('failed', (job, error) => {
      logger.error('[JobQueue] Job failed', {
        jobId: job.id,
        error: error.message,
        attemptsMade: job.attemptsMade,
      });
    });

    this.automationQueue.on('stalled', job => {
      logger.warn('[JobQueue] Job stalled', {
        jobId: job.id,
      });
    });

    this.automationQueue.on('progress', (job, progress) => {
      logger.debug('[JobQueue] Job progress', {
        jobId: job.id,
        progress: progress,
      });
    });

    this.automationQueue.on('error', error => {
      logger.error('[JobQueue] Queue error', {
        error: error && error.message ? error.message : String(error),
      });
    });
  }

  /**
   * Add a browser automation job to the queue
   */
  async addAutomationJob(jobData) {
    const queue = await this.getReadyQueue();

    try {
      const jobType = jobData.type || 'defect_automation';
      const queueName = jobType === 'form_automation' ? 'form-automation' : 'browser-automation';

      const payload = {
        type: jobType,
        project_id: jobData.project_id,
        user_id: jobData.user_id,
        asbuilt_record_id: jobData.asbuilt_record_id,
      };

      if (jobData.authorization || jobData.authToken || jobData.auth_token) {
        payload.authorization = jobData.authorization || jobData.authToken || jobData.auth_token;
      }

      if (jobType === 'form_automation') {
        payload.form_record = jobData.form_record;
        payload.item_type = jobData.item_type;
        payload.positioning = jobData.positioning;
      } else {
        payload.defect_data = jobData.defect_data;
        payload.upload_id = jobData.upload_id;
      }

      const jobIdPrefix =
        jobType === 'form_automation'
          ? `form-automation-${jobData.form_record?.id || Date.now()}`
          : `automation-${jobData.upload_id || Date.now()}`;

      const job = await queue.add(queueName, payload, {
        jobId: `${jobIdPrefix}-${Math.random().toString(36).substring(7)}`,
        timeout: 300000,
        attempts: 3,
        // Keep finished jobs briefly so status lookups can report completed or failed.
        removeOnComplete: COMPLETED_JOB_RETENTION,
        removeOnFail: FAILED_JOB_RETENTION,
      });

      logger.info('[JobQueue] Automation job added', {
        jobId: job.id,
        jobType,
        projectId: jobData.project_id,
        uploadId: jobData.upload_id,
        formId: jobData.form_record?.id,
      });

      return {
        jobId: job.id,
        status: 'queued',
      };
    } catch (error) {
      logger.error('[JobQueue] Failed to add automation job', {
        error: error.message,
        jobType: jobData.type,
        projectId: jobData.project_id,
      });
      throw error;
    }
  }

  async getJob(jobId) {
    const queue = await this.getReadyQueue();

    try {
      const job = await queue.getJob(jobId);
      if (!job) {
        return null;
      }

      let state = await job.getState();
      if (state === 'stuck' || state === 'unknown') {
        if (!job.finishedOn) {
          return null;
        }
        state = job.failedReason ? 'failed' : 'completed';
      }
      const progress = job.progress();

      return {
        id: job.id,
        data: job.data,
        state: state,
        progress: progress,
        returnvalue: job.returnvalue,
        failedReason: job.failedReason,
        attemptsMade: job.attemptsMade,
        timestamp: job.timestamp,
        processedOn: job.processedOn,
        finishedOn: job.finishedOn,
      };
    } catch (error) {
      logger.error('[JobQueue] Failed to get job', {
        jobId,
        error: error.message,
      });
      throw error;
    }
  }

  async getJobsByProject(projectId) {
    const queue = await this.getReadyQueue();

    try {
      const states = ['waiting', 'active', 'completed', 'failed'];
      const groups = await Promise.all(states.map(state => queue.getJobs([state], 0, -1)));

      return groups.flatMap((jobs, index) =>
        jobs
          .filter(job => job && job.data.project_id === projectId)
          .map(job => ({
            id: job.id,
            data: job.data,
            state: states[index],
            progress: job.progress(),
            returnvalue: job.returnvalue,
            failedReason: job.failedReason,
          }))
      );
    } catch (error) {
      logger.error('[JobQueue] Failed to get jobs by project', {
        projectId,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Close the queue and Redis connection
   */
  async close() {
    this.stopRecovery();
    if (this.initializePromise) {
      await this.initializePromise.catch(() => {});
    }
    await this.cleanupPartialInitialization();
    logger.info('[JobQueue] Queue and Redis connections closed');
  }
}

const jobQueueService = new JobQueueService();

module.exports = jobQueueService;
