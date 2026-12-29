/**
 * AI Connector Service
 *
 * This service handles the connection to the AI service for document analysis,
 * data extraction, and QC data analysis.
 */

const config = require('../config/env');
const logger = require('../lib/logger');

// AI service endpoint (in a real production environment, this would be a separate service)
const AI_SERVICE_URL = config.raw.AI_SERVICE_URL || 'http://localhost:5001';

/**
 * Check if the OpenAI API Key is configured
 * @returns {boolean} Whether the OpenAI API key is available
 */
function isOpenAIConfigured() {
  return Boolean(config.secrets.openai || process.env.OPENAI_API_KEY);
}

const ASTRA_MODEL = 'gpt-6.3-astra';

function getOpenAIApiKey() {
  return config.secrets.openai || process.env.OPENAI_API_KEY;
}

function parseJsonContent(content) {
  if (!content || typeof content !== 'string') {
    throw new Error('AI service returned an empty response');
  }

  const trimmed = content.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return JSON.parse(fenced ? fenced[1].trim() : trimmed);
}

async function callAstraJson(systemPrompt, userPrompt, maxCompletionTokens = 2048) {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getOpenAIApiKey()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: ASTRA_MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_completion_tokens: maxCompletionTokens,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
    }),
  });

  if (!response.ok) {
    throw new Error('AI service request failed');
  }

  const aiResponse = await response.json();
  return parseJsonContent(aiResponse.choices?.[0]?.message?.content);
}

function summarizeDocuments(documents) {
  return documents.map(document => ({
    id: document.id,
    name: document.name || document.filename || document.title,
    type: document.type || document.mimeType,
    text: typeof document.text === 'string' ? document.text.slice(0, 4000) : undefined,
    content: typeof document.content === 'string' ? document.content.slice(0, 4000) : undefined,
  }));
}

/**
 * Initialize connection to AI services
 */
async function initAIServices() {
  // In a production app, this would verify the AI service is available
  // For now, we'll just check if the OpenAI API key is configured
  if (!isOpenAIConfigured()) {
    logger.warn('OpenAI API key is not configured. Using fallback algorithms for AI features.');
  }

  // Set up any necessary configurations
  return Promise.resolve();
}

/**
 * Analyze documents using AI
 * @param {Array} documents Array of document objects to analyze
 * @param {string} question Question to focus the analysis on
 * @returns {Object} Analysis results
 */
async function analyzeDocuments(documents, question) {
  try {
    if (isOpenAIConfigured()) {
      const analysis = await callAstraJson(
        'Analyze the provided project documents and answer the question. Return JSON with insights (array of {type, text}) and summary (string). Base every finding on the supplied documents.',
        `Question: ${question}\nDocuments: ${JSON.stringify(summarizeDocuments(documents))}`,
        2048
      );

      return {
        insights: Array.isArray(analysis.insights) ? analysis.insights : [],
        summary: analysis.summary || 'Document analysis completed.',
      };
    } else {
      // Fallback to basic analysis without AI
      return {
        insights: [
          {
            type: 'key_finding',
            text: 'Document analysis completed using basic pattern matching.',
          },
        ],
        summary:
          'Basic document analysis complete. For more detailed insights, configure the OpenAI API key.',
      };
    }
  } catch (error) {
    logger.error('Error analyzing documents', {
      error: {
        message: error.message,
        stack: error.stack,
      },
    });
    throw new Error('Failed to analyze documents');
  }
}

/**
 * Extract structured data from a document
 * @param {Object} file File object to extract data from
 * @param {string} extractionType Type of extraction to perform
 * @returns {Object} Extracted structured data
 */
async function extractDataFromDocument(file, extractionType = 'auto') {
  try {
    if (isOpenAIConfigured()) {
      const extractedData = await callAstraJson(
        `Extract structured data from the provided document. Return a JSON object based on extraction type: ${extractionType}`,
        `Document content: ${file.text || file.content || 'No text content available'}`,
        4096
      );

      return {
        extractionType,
        data: extractedData,
      };
    } else {
      // Fallback to basic extraction without AI
      return {
        extractionType: extractionType,
        data: {
          note: 'Basic data extraction performed. For advanced extraction, configure the OpenAI API key.',
        },
      };
    }
  } catch (error) {
    logger.error('Error extracting data from document', {
      error: {
        message: error.message,
        stack: error.stack,
      },
    });
    throw new Error('Failed to extract data from document');
  }
}

/**
 * Analyze QC data to find patterns and anomalies
 * @param {Array} qcData Array of QC data objects to analyze
 * @returns {Object} Analysis results
 */
async function analyzeQCData(qcData) {
  try {
    if (isOpenAIConfigured()) {
      const totalSamples = qcData.length;
      const passedTests = qcData.filter(item => item.result === 'Pass').length;
      const failedTests = totalSamples - passedTests;
      const analysis = await callAstraJson(
        'Analyze the provided QC test records for patterns, anomalies, and quality-control recommendations. Return JSON with insights (array of {type, title, description, severity, category}) and anomalies (number). Base every finding on the supplied records.',
        `QC data: ${JSON.stringify(qcData)}`,
        3072
      );

      return {
        summary: {
          totalSamples,
          passedTests,
          failedTests,
          anomalies: Number.isFinite(analysis.anomalies) ? analysis.anomalies : failedTests,
        },
        insights: Array.isArray(analysis.insights) ? analysis.insights : [],
      };
    } else {
      // Fallback to basic statistical analysis without AI
      const totalSamples = qcData.length;
      const passedTests = qcData.filter(item => item.result === 'Pass').length;
      const failedTests = totalSamples - passedTests;

      return {
        summary: {
          totalSamples,
          passedTests,
          failedTests,
          anomalies: failedTests,
        },
        insights: [
          {
            type: 'summary',
            title: 'Basic Analysis Completed',
            description: `Analysis completed using basic statistical methods. ${passedTests} of ${totalSamples} samples passed testing.`,
            severity: failedTests > 0 ? 'medium' : 'low',
            category: 'Overview',
          },
        ],
      };
    }
  } catch (error) {
    logger.error('Error analyzing QC data', {
      error: {
        message: error.message,
        stack: error.stack,
      },
    });
    throw new Error('Failed to analyze QC data');
  }
}

/**
 * Generate automated recommendations based on project data
 * @param {Object} projectData Project data object
 * @returns {Object} Recommendations
 */
async function generateRecommendations(projectData) {
  try {
    if (isOpenAIConfigured()) {
      const payload = await callAstraJson(
        'Analyze the provided project data and generate actionable recommendations for quality control improvements. Return JSON with a recommendations array. Each item must include title, description, impact (high/medium/low), and category.',
        `Project data: ${JSON.stringify(projectData)}`,
        3072
      );
      const recommendations = Array.isArray(payload)
        ? payload
        : Array.isArray(payload.recommendations)
          ? payload.recommendations
          : [];

      return { recommendations };
    } else {
      // Fallback to basic recommendations without AI
      return {
        recommendations: [
          {
            title: 'Basic Recommendations Available',
            description:
              'For detailed, AI-powered recommendations based on your specific project data, configure the OpenAI API key.',
            impact: 'medium',
            category: 'System',
          },
        ],
      };
    }
  } catch (error) {
    logger.error('Error generating recommendations', {
      error: {
        message: error.message,
        stack: error.stack,
      },
    });
    throw new Error('Failed to generate recommendations');
  }
}

/**
 * Generate an automated project report
 * @param {Object} projectData Project data object
 * @param {string} reportType Type of report to generate (summary, technical, compliance)
 * @returns {Object} Generated report
 */
async function generateProjectReport(projectData, reportType = 'summary') {
  try {
    if (isOpenAIConfigured()) {
      const report = await callAstraJson(
        `Generate a ${reportType} project report from the provided project data. Return JSON with title (string) and content.sections (array of {title, content}). Base the report on the supplied data.`,
        `Project data: ${JSON.stringify({
          ...projectData,
          documents: summarizeDocuments(projectData.documents || []),
        })}`,
        4096
      );
      const projectName = projectData.project?.name || projectData.name || 'Project';

      return {
        reportType,
        title:
          report.title ||
          `${projectName} - ${reportType.charAt(0).toUpperCase() + reportType.slice(1)} Report`,
        date: new Date().toISOString(),
        content: {
          sections: Array.isArray(report.content?.sections) ? report.content.sections : [],
        },
      };
    } else {
      // Fallback to basic report without AI
      return {
        reportType,
        title: `${projectData.name} - Basic Report`,
        date: new Date().toISOString(),
        content: {
          sections: [
            {
              title: 'Project Overview',
              content: 'Basic project information compiled from available data.',
            },
            {
              title: 'Limited Report Functionality',
              content:
                'For detailed, AI-generated reports with insights and recommendations, configure the OpenAI API key.',
            },
          ],
        },
      };
    }
  } catch (error) {
    logger.error('Error generating project report', {
      error: {
        message: error.message,
        stack: error.stack,
      },
    });
    throw new Error('Failed to generate project report');
  }
}

module.exports = {
  isOpenAIConfigured,
  initAIServices,
  analyzeDocuments,
  extractDataFromDocument,
  analyzeQCData,
  generateRecommendations,
  generateProjectReport,
};
