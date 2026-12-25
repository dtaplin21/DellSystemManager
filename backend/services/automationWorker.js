const axios = require('axios');
const { Pool } = require('pg');
const logger = require('../lib/logger');
const config = require('../config/env');
const { requireFlaskAuthorization } = require('./flaskOutboundAuth');

/**
 * Automation Worker
 * Processes browser automation jobs from the queue
 */
class AutomationWorker {
  constructor() {
    this.pool = new Pool({
      connectionString: config.databaseUrl,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
    });
    this.AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:5001';
  }

  /**
   * Process a browser automation job
   * @param {Object} job - Bull job object
   * @returns {Promise<Object>} - Job result
   */
  async processJob(job) {
    const { type, project_id, form_record, user_id, item_type, positioning,
            defect_data, upload_id, asbuilt_record_id } = job.data;
    const jobId = job.id;

    logger.info('[AutomationWorker] Processing job', {
      jobId,
      jobType: type,
      projectId: project_id,
      uploadId: upload_id,
      formId: form_record?.id
    });

    // Route to appropriate handler based on job type
    if (type === 'form_automation') {
      return await this.processFormAutomation(job);
    } else {
      return await this.processDefectAutomation(job);
    }
  }

  /**
   * Process form automation job
   * @param {Object} job - Bull job object
   * @returns {Promise<Object>} - Job result
   */
  async processFormAutomation(job) {
    const { form_record, project_id, user_id, item_type, positioning, asbuilt_record_id } = job.data;
    const jobId = job.id;

    // #region debug log
    fetch('http://127.0.0.1:7242/ingest/84023283-6bf6-4478-bbf7-27311cfc4893',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'automationWorker.js:50',message:'Processing form automation job',data:{jobId,formId:form_record?.id,itemType:item_type,projectId:project_id},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'C'})}).catch(()=>{});
    // #endregion

    try {
      // Update job status in database to 'processing'
      await this.updateJobStatus(jobId, 'processing', 0, null, asbuilt_record_id);

      // Update progress: 10% - Starting
      await job.progress(10);
      await this.updateJobStatus(jobId, 'processing', 10, null, asbuilt_record_id);

      // Call AI service for form-based browser automation
      logger.info('[AutomationWorker] Calling AI service for form automation', {
        jobId,
        formId: form_record.id,
        itemType: item_type,
        aiServiceUrl: this.AI_SERVICE_URL
      });

      // #region debug log
      fetch('http://127.0.0.1:7242/ingest/84023283-6bf6-4478-bbf7-27311cfc4893',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'automationWorker.js:70',message:'Calling AI service endpoint',data:{jobId,aiServiceUrl:this.AI_SERVICE_URL,endpoint:`${this.AI_SERVICE_URL}/api/automate-from-form`},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'D'})}).catch(()=>{});
      // #endregion

      const automationResponse = await axios.post(
        `${this.AI_SERVICE_URL}/api/automate-from-form`,
        {
          form_record: form_record,
          project_id: project_id,
          user_id: user_id,
          item_type: item_type,
          positioning: positioning
        },
        {
          timeout: 300000, // 5 minutes timeout
          headers: requireFlaskAuthorization({
            jobData: job.data,
            userId: user_id,
          }),
        }
      );

      // Update progress: 90% - Processing response
      await job.progress(90);
      await this.updateJobStatus(jobId, 'processing', 90, null, asbuilt_record_id);

      // #region debug log
      fetch('http://127.0.0.1:7242/ingest/84023283-6bf6-4478-bbf7-27311cfc4893',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'automationWorker.js:91',message:'AI service response received',data:{jobId,success:automationResponse.data.success,itemId:automationResponse.data.item_id,responseData:automationResponse.data},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'D'})}).catch(()=>{});
      // #endregion

      const result = {
        success: automationResponse.data.success !== false,
        jobId: automationResponse.data.job_id,
        itemId: automationResponse.data.item_id,
        itemType: item_type,
        message: automationResponse.data.success ? 'Item created successfully' : automationResponse.data.error
      };

      // Update progress: 100% - Completed
      await job.progress(100);
      await this.updateJobStatus(jobId, 'completed', 100, result, asbuilt_record_id);

      // #region debug log
      fetch('http://127.0.0.1:7242/ingest/84023283-6bf6-4478-bbf7-27311cfc4893',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'automationWorker.js:100',message:'Form automation job completed successfully',data:{jobId,result},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'D'})}).catch(()=>{});
      // #endregion

      logger.info('[AutomationWorker] Form automation job completed successfully', {
        jobId,
        result
      });

      return result;
    } catch (error) {
      // #region debug log
      fetch('http://127.0.0.1:7242/ingest/84023283-6bf6-4478-bbf7-27311cfc4893',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'automationWorker.js:109',message:'Form automation job failed',data:{jobId,error:error.message,responseData:error.response?.data,statusCode:error.response?.status},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'D'})}).catch(()=>{});
      // #endregion
      logger.error('[AutomationWorker] Form automation job failed', {
        jobId,
        error: error.message,
        stack: error.stack,
        response: error.response?.data
      });

      const errorMessage = error.response?.data?.error || error.message || 'Unknown error';
      
      // Update job status to 'failed'
      await this.updateJobStatus(jobId, 'failed', job.progress() || 0, null, asbuilt_record_id, errorMessage);

      throw error;
    }
  }

  /**
   * Process defect-based automation job (existing functionality)
   * @param {Object} job - Bull job object
   * @returns {Promise<Object>} - Job result
   */
  async processDefectAutomation(job) {
    const { project_id, defect_data, user_id, upload_id, asbuilt_record_id } = job.data;
    const jobId = job.id;

    try {
      // Update job status in database to 'processing'
      await this.updateJobStatus(jobId, 'processing', 0, null, asbuilt_record_id);

      // Update progress: 10% - Starting
      await job.progress(10);
      await this.updateJobStatus(jobId, 'processing', 10, null, asbuilt_record_id);

      // Call AI service for browser automation
      logger.info('[AutomationWorker] Calling AI service for browser automation', {
        jobId,
        aiServiceUrl: this.AI_SERVICE_URL
      });

      const automationResponse = await axios.post(
        `${this.AI_SERVICE_URL}/api/ai/automate-panel-population`,
        {
          project_id: project_id,
          defect_data: defect_data,
          user_id: user_id,
          upload_id: upload_id
        },
        {
          timeout: 300000, // 5 minutes timeout
          headers: requireFlaskAuthorization({
            jobData: job.data,
            userId: user_id,
          }),
          onUploadProgress: (progressEvent) => {
            // Update progress based on upload progress (10-90%)
            const progress = 10 + Math.floor((progressEvent.loaded / progressEvent.total) * 80);
            job.progress(progress);
            this.updateJobStatus(jobId, 'processing', progress, null, asbuilt_record_id).catch(err => {
              logger.warn('[AutomationWorker] Failed to update progress', { error: err.message });
            });
          }
        }
      );

      // Update progress: 90% - Processing response
      await job.progress(90);
      await this.updateJobStatus(jobId, 'processing', 90, null, asbuilt_record_id);

      const result = {
        status: automationResponse.data.status || 'success',
        message: automationResponse.data.message || 'Panel layout updated successfully',
        panels_created: automationResponse.data.panels_created || 0,
        details: automationResponse.data.details || {}
      };

      // Update progress: 100% - Completed
      await job.progress(100);
      await this.updateJobStatus(jobId, 'completed', 100, result, asbuilt_record_id);

      logger.info('[AutomationWorker] Job completed successfully', {
        jobId,
        result
      });

      return result;
    } catch (error) {
      logger.error('[AutomationWorker] Job failed', {
        jobId,
        error: error.message,
        stack: error.stack,
        response: error.response?.data
      });

      const errorMessage = error.response?.data?.error || error.message || 'Unknown error';
      
      // Update job status to 'failed'
      await this.updateJobStatus(jobId, 'failed', job.progress() || 0, null, asbuilt_record_id, errorMessage);

      throw error;
    }
  }

  /**
   * Update job status in database
   * @param {string} jobId - Job ID
   * @param {string} status - Job status
   * @param {number} progress - Job progress (0-100)
   * @param {Object} result - Job result
   * @param {string} asbuiltRecordId - As-built record ID
   * @param {string} errorMessage - Error message if failed
   */
  async updateJobStatus(jobId, status, progress, result, asbuiltRecordId, errorMessage = null) {
    const client = await this.pool.connect();
    try {
      const now = new Date();
      
      // Check if job record exists
      const existingJob = await client.query(
        'SELECT id FROM automation_jobs WHERE job_id = $1',
        [jobId]
      );

      if (existingJob.rows.length === 0) {
        // Create new job record
        await client.query(
          `INSERT INTO automation_jobs (
            job_id, asbuilt_record_id, project_id, status, progress, result, error_message, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            jobId,
            asbuiltRecordId,
            result?.project_id || null, // Will be updated when we have project_id
            status,
            progress,
            result ? JSON.stringify(result) : null,
            errorMessage,
            now
          ]
        );
      } else {
        // Update existing job record
        const updateFields = ['status = $2', 'progress = $3'];
        const updateValues = [jobId, status, progress];
        let paramIndex = 4;

        if (result !== null) {
          updateFields.push(`result = $${paramIndex}`);
          updateValues.push(JSON.stringify(result));
          paramIndex++;
        }

        if (errorMessage !== null) {
          updateFields.push(`error_message = $${paramIndex}`);
          updateValues.push(errorMessage);
          paramIndex++;
        }

        if (status === 'processing' && !existingJob.rows[0].started_at) {
          updateFields.push(`started_at = $${paramIndex}`);
          updateValues.push(now);
          paramIndex++;
        }

        if (status === 'completed' || status === 'failed') {
          updateFields.push(`completed_at = $${paramIndex}`);
          updateValues.push(now);
          paramIndex++;
        }

        if (asbuiltRecordId) {
          updateFields.push(`asbuilt_record_id = $${paramIndex}`);
          updateValues.push(asbuiltRecordId);
          paramIndex++;
        }

        await client.query(
          `UPDATE automation_jobs SET ${updateFields.join(', ')} WHERE job_id = $1`,
          updateValues
        );
      }
    } catch (error) {
      logger.error('[AutomationWorker] Failed to update job status in database', {
        jobId,
        error: error.message
      });
      // Don't throw - job processing should continue even if DB update fails
    } finally {
      client.release();
    }
  }

  /**
   * Update project_id in job record (called after asbuilt record is created)
   * @param {string} jobId - Job ID
   * @param {string} projectId - Project ID
   */
  async updateProjectId(jobId, projectId) {
    const client = await this.pool.connect();
    try {
      await client.query(
        'UPDATE automation_jobs SET project_id = $1 WHERE job_id = $2',
        [projectId, jobId]
      );
    } catch (error) {
      logger.error('[AutomationWorker] Failed to update project_id', {
        jobId,
        error: error.message
      });
    } finally {
      client.release();
    }
  }

  /**
   * Close database connection pool
   */
  async close() {
    await this.pool.end();
  }
}

module.exports = AutomationWorker;

