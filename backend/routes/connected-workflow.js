console.log('✅ connected-workflow.js route file loaded');
const express = require('express');
const router = express.Router();
const { auth } = require('../middlewares/auth');
const { requireProjectAccess } = require('../middlewares/projectAccess');
const aiWorkflowOrchestrator = require('../services/ai-workflow-orchestrator');
const structuredWorkflowOrchestrator = require('../services/structured-workflow-orchestrator');
const projectContextStore = require('../services/project-context-store');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const {
  sanitizeFilename,
  hasPathTraversal,
  resolveInsideDirectory,
} = require('../utils/sanitizeFilename');
const { confineDocumentPath } = require('../utils/projectUploadPath');
const {
  failClosedUploadGate,
  localAdapterAllowed,
  storageUnavailablePayload,
} = require('../services/documentStorageAdapter');

function mapConnectedWorkflowAuthError(error, res) {
  if (!error) {
    return false;
  }

  if (
    error.code === 'PROJECT_NOT_FOUND' ||
    error.status === 404 ||
    error.message === 'Project not found'
  ) {
    res.status(404).json({ message: 'Project not found' });
    return true;
  }

  if (error.code === 'AUTH_USER_REQUIRED' || error.status === 401) {
    res.status(401).json({
      message: 'Access denied. No token provided.',
      code: 'NO_TOKEN',
    });
    return true;
  }

  if (error.code === 'DOCUMENT_PATH_REJECTED') {
    res.status(400).json({
      success: false,
      error: 'Document path is not allowed',
    });
    return true;
  }

  return false;
}

function confineToProjectUploadDir(projectId, filePath) {
  if (filePath === null || filePath === undefined || filePath === '') {
    return { provided: false, ok: true, path: null };
  }
  if (typeof filePath !== 'string' || !projectId) {
    return { provided: true, ok: false, path: null };
  }

  const uploadRoot = path.resolve(__dirname, '../uploads');
  const projectDir = path.resolve(uploadRoot, String(projectId));
  if (projectDir !== uploadRoot && !projectDir.startsWith(uploadRoot + path.sep)) {
    return { provided: true, ok: false, path: null };
  }

  let candidate;
  try {
    candidate = path.resolve(filePath);
    if (fs.existsSync(candidate)) {
      candidate = fs.realpathSync(candidate);
    }
  } catch (error) {
    return { provided: true, ok: false, path: null };
  }

  let realProjectDir = projectDir;
  try {
    if (fs.existsSync(projectDir)) {
      realProjectDir = fs.realpathSync(projectDir);
    }
  } catch (error) {
    return { provided: true, ok: false, path: null };
  }

  if (candidate !== realProjectDir && !candidate.startsWith(realProjectDir + path.sep)) {
    return { provided: true, ok: false, path: null };
  }

  return { provided: true, ok: true, path: candidate };
}

function isOwnerScopedFailure(error) {
  return (
    error?.code === 'PROJECT_NOT_FOUND' ||
    error?.code === 'AUTH_USER_REQUIRED' ||
    error?.status === 404 ||
    error?.status === 401 ||
    error?.message === 'Project not found'
  );
}

function workflowsForChange(componentType, data) {
  const workflowsToTrigger = [];

  switch (componentType) {
    case 'documents':
      workflowsToTrigger.push('asbuilt_automation');
      workflowsToTrigger.push('document_analysis');
      if (data && data.type === 'handwritten') {
        workflowsToTrigger.push('handwritten_analysis');
      }
      workflowsToTrigger.push('specification_compliance');
      workflowsToTrigger.push('cross_component');
      break;
    case 'panel_layout':
      workflowsToTrigger.push('panel_optimization');
      workflowsToTrigger.push('specification_compliance');
      workflowsToTrigger.push('cross_component');
      break;
    case 'qc_data':
      workflowsToTrigger.push('qc_analysis');
      workflowsToTrigger.push('specification_compliance');
      workflowsToTrigger.push('cross_component');
      break;
    case 'project':
      workflowsToTrigger.push('specification_compliance');
      workflowsToTrigger.push('project_management');
      break;
    default:
      workflowsToTrigger.push('comprehensive');
  }

  return workflowsToTrigger;
}

async function runAutoTriggerWorkflows({ projectId, userId, changeType, componentType, data }) {
  const workflowsToTrigger = workflowsForChange(componentType, data);
  const results = {};

  for (const workflowType of workflowsToTrigger) {
    try {
      results[workflowType] = await aiWorkflowOrchestrator.orchestrateProjectWorkflow(
        projectId,
        workflowType,
        userId
      );
    } catch (error) {
      if (isOwnerScopedFailure(error)) {
        throw error;
      }
      console.error(`Error in ${workflowType} workflow:`, error);
      results[workflowType] = { error: error.message };
    }
  }

  return {
    success: true,
    projectId,
    changeType,
    componentType,
    triggeredWorkflows: workflowsToTrigger,
    results,
    timestamp: new Date().toISOString(),
  };
}

/**
 * GET /api/connected-workflow/status/:projectId
 * Get the current status of connected workflows for a project
 */
router.get('/status/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const userId = req.user.id;

    const context = await projectContextStore.getProjectContext(projectId, userId);
    const crossInsights = await projectContextStore.getCrossComponentInsights(projectId, userId);
    const aiInsights = await projectContextStore.getAIInsights(projectId, userId);

    res.json({
      success: true,
      projectId,
      context: {
        documents: context.documents.length,
        panels: context.panelLayout ? context.panelLayout.panels.length : 0,
        qcRecords: context.qcData.length,
        lastUpdated: context.lastUpdated,
      },
      crossInsights,
      aiInsights: Object.keys(aiInsights),
      availableWorkflows: [
        'comprehensive',
        'document_analysis',
        'handwritten_analysis',
        'specification_compliance',
        'panel_optimization',
        'qc_analysis',
        'cross_component',
        'project_management',
        'asbuilt_automation',
      ],
    });
  } catch (error) {
    if (mapConnectedWorkflowAuthError(error, res)) {
      return;
    }
    console.error('Error getting workflow status:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/connected-workflow/trigger/:projectId
 * Trigger a specific workflow for a project
 */
router.post('/trigger/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { workflowType = 'comprehensive', triggerSource } = req.body;
    const userId = req.user.id;

    console.log(
      `Triggering ${workflowType} workflow for project ${projectId} from ${triggerSource}`
    );

    if (workflowType === 'asbuilt_automation') {
      const excel = confineToProjectUploadDir(projectId, req.body?.excelPath);
      const handwritten = confineToProjectUploadDir(projectId, req.body?.handwrittenFilePath);
      if ((excel.provided && !excel.ok) || (handwritten.provided && !handwritten.ok)) {
        return res.status(400).json({
          success: false,
          error: 'File path is outside the project upload directory',
        });
      }

      const runResult = await structuredWorkflowOrchestrator.runAsbuiltAutomation({
        projectId,
        userId,
        excelPath: excel.path,
        domain: req.body?.domain,
        fileId: req.body?.fileId,
        fileName: req.body?.fileName,
        handwrittenFilePath: handwritten.path,
        handwrittenMimeType: req.body?.handwrittenMimeType,
        metadata: req.body?.metadata,
      });

      return res.json({
        success: true,
        projectId,
        workflowType,
        triggerSource,
        results: runResult,
        timestamp: new Date().toISOString(),
      });
    }

    const results = await aiWorkflowOrchestrator.orchestrateProjectWorkflow(
      projectId,
      workflowType,
      userId
    );

    res.json({
      success: true,
      projectId,
      workflowType,
      triggerSource,
      results,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    if (mapConnectedWorkflowAuthError(error, res)) {
      return;
    }
    console.error('Error triggering workflow:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/connected-workflow/auto-trigger/:projectId
 * Automatically trigger appropriate workflows based on data changes
 */
router.post('/auto-trigger/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { changeType, componentType, data } = req.body;
    const userId = req.user.id;

    console.log(
      `Auto-triggering workflows for project ${projectId} due to ${changeType} in ${componentType}`
    );

    const payload = await runAutoTriggerWorkflows({
      projectId,
      userId,
      changeType,
      componentType,
      data,
    });

    res.json(payload);
  } catch (error) {
    if (mapConnectedWorkflowAuthError(error, res)) {
      return;
    }
    console.error('Error in auto-trigger:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/connected-workflow/insights/:projectId
 * Get AI insights and recommendations for a project
 */
router.get('/insights/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { insightType } = req.query;
    const userId = req.user.id;

    let insights;
    if (insightType) {
      insights = await projectContextStore.getAIInsight(projectId, insightType, userId);
    } else {
      insights = await projectContextStore.getAIInsights(projectId, userId);
    }

    res.json({
      success: true,
      projectId,
      insightType: insightType || 'all',
      insights,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    if (mapConnectedWorkflowAuthError(error, res)) {
      return;
    }
    console.error('Error getting insights:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/connected-workflow/excel-export/:projectId
 * Get Excel export data for handwritten documents
 */
router.get('/excel-export/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { documentName } = req.query;
    const userId = req.user.id;

    const excelData = await projectContextStore.getAIInsight(projectId, 'excel_export', userId);

    if (!excelData) {
      return res.status(404).json({
        success: false,
        error: 'No Excel export data found for this project',
      });
    }

    // Filter by document name if specified
    if (documentName) {
      const filteredData = excelData.filter(
        excelExport => excelExport.metadata && excelExport.metadata.documentName === documentName
      );

      if (filteredData.length === 0) {
        return res.status(404).json({
          success: false,
          error: `No Excel export data found for document: ${documentName}`,
        });
      }

      return res.json({
        success: true,
        projectId,
        documentName,
        excelData: filteredData[0],
        timestamp: new Date().toISOString(),
      });
    }

    res.json({
      success: true,
      projectId,
      excelData,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    if (mapConnectedWorkflowAuthError(error, res)) {
      return;
    }
    console.error('Error getting Excel export:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * POST /api/connected-workflow/update-context/:projectId
 * Update project context and trigger relevant workflows
 */
router.post('/update-context/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { componentType, data, action } = req.body;
    const userId = req.user.id;

    console.log(`Updating context for project ${projectId}: ${action} ${componentType}`);

    let contextData = data;
    if (componentType === 'documents' && (action === 'add' || action === 'update')) {
      const confinedPath = confineDocumentPath(projectId, data && data.path);
      if (!confinedPath) {
        return res.status(400).json({
          success: false,
          error: 'Document path is not allowed',
        });
      }
      contextData = { ...(data || {}), path: confinedPath };
    }

    // Update the project context
    await projectContextStore.updateProjectContext(
      projectId,
      componentType,
      contextData,
      action,
      userId
    );

    const workflowsTriggered = await runAutoTriggerWorkflows({
      projectId,
      userId,
      changeType: action,
      componentType,
      data: contextData,
    });

    res.json({
      success: true,
      projectId,
      componentType,
      action,
      contextUpdated: true,
      workflowsTriggered,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    if (mapConnectedWorkflowAuthError(error, res)) {
      return;
    }
    console.error('Error updating context:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/connected-workflow/recommendations/:projectId
 * Get AI recommendations for a project
 */
router.get('/recommendations/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { category } = req.query;
    const userId = req.user.id;

    // Get project management insights
    const context = await projectContextStore.getProjectContext(projectId, userId);
    const projectManagement = await aiWorkflowOrchestrator.runProjectManagementWorkflow(context);

    // Get action items
    const actionItems = await aiWorkflowOrchestrator.generateActionItems(context, {
      projectManagement,
    });

    // Get specification compliance
    const compliance = await aiWorkflowOrchestrator.checkSpecificationCompliance(context);

    const recommendations = {
      projectManagement: projectManagement,
      actionItems: actionItems,
      specificationCompliance: compliance,
      categories: {
        critical: actionItems.critical || [],
        high: actionItems.high || [],
        medium: actionItems.medium || [],
        low: actionItems.low || [],
      },
    };

    if (category && recommendations.categories[category]) {
      res.json({
        success: true,
        projectId,
        category,
        recommendations: recommendations.categories[category],
        timestamp: new Date().toISOString(),
      });
    } else {
      res.json({
        success: true,
        projectId,
        recommendations,
        timestamp: new Date().toISOString(),
      });
    }
  } catch (error) {
    if (mapConnectedWorkflowAuthError(error, res)) {
      return;
    }
    console.error('Error getting recommendations:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// AI Q&A endpoint for project-specific questions
router.post('/ask-question/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const { question } = req.body;
    const userId = req.user.id;
    if (!question) {
      return res.status(400).json({ error: 'No question provided.' });
    }

    // Get project context
    const context = await projectContextStore.getProjectContext(projectId, userId);

    // Compose context summary for the AI
    const contextSummary =
      `Project: ${context.project.name}\n` +
      `Description: ${context.project.description || ''}\n` +
      `Documents: ${context.documents.map(d => d.name).join(', ')}\n` +
      `Panel count: ${context.panelLayout ? context.panelLayout.panels.length : 0}\n` +
      `QC records: ${context.qcData.length}`;

    // Call OpenAI with project context and user question
    const response = await aiWorkflowOrchestrator.openai.chat.completions.create({
      model: 'gpt-6.3-astra',
      messages: [
        {
          role: 'system',
          content: `You are an expert geosynthetic project assistant. Answer user questions using ONLY the context below. If the answer is not in the documents or project context, say so.\n\nContext:\n${contextSummary}`,
        },
        {
          role: 'user',
          content: question,
        },
      ],
      max_completion_tokens: 2048,
      reasoning_effort: 'low',
    });

    res.json({
      answer: response.choices[0].message.content,
      references: [], // Optionally, add document references if you extract them
    });
  } catch (error) {
    if (mapConnectedWorkflowAuthError(error, res)) {
      return;
    }
    console.error('AI Q&A error:', error);
    res.status(500).json({ error: 'Failed to answer question.' });
  }
});

// Set up multer storage for document uploads
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
  console.log('📁 Created upload directory:', uploadDir);
}
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    if (!localAdapterAllowed()) {
      return cb(new Error('STORAGE_UNAVAILABLE'));
    }
    const { projectId } = req.params;
    const projectDir = path.join(uploadDir, projectId);
    if (!fs.existsSync(projectDir)) {
      fs.mkdirSync(projectDir, { recursive: true });
      console.log('📁 Created project upload directory:', projectDir);
    }
    cb(null, projectDir);
  },
  filename: function (req, file, cb) {
    const timestamp = Date.now();
    const safeName = sanitizeFilename(file.originalname, { fallback: 'upload.pdf' });
    const filename = `${timestamp}-${safeName}`;
    cb(null, filename);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const allowedFileTypes = ['.pdf', '.xls', '.xlsx', '.doc', '.docx', '.txt', '.csv'];
    if (hasPathTraversal(file.originalname)) {
      return cb(new Error('Invalid filename'));
    }
    const ext = path.extname(sanitizeFilename(file.originalname)).toLowerCase();
    if (allowedFileTypes.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, Excel, Word, text, and CSV files are allowed.'));
    }
  },
});

// Document upload endpoint
router.post(
  '/upload-document/:projectId',
  auth,
  requireProjectAccess,
  failClosedUploadGate,
  upload.single('file'),
  async (req, res) => {
    console.log('=== Document Upload Request Received ===');
    console.log('Request headers:', {
      'content-type': req.headers['content-type'],
      authorization: req.headers.authorization ? 'Bearer [HIDDEN]' : 'none',
      'user-agent': req.headers['user-agent'],
    });
    console.log('Request body keys:', Object.keys(req.body || {}));
    console.log('Request files:', req.files ? Object.keys(req.files) : 'none');
    console.log('Request file (single):', req.file ? 'present' : 'none');

    try {
      const { projectId } = req.params;
      const userId = req.user.id;
      console.log('Project ID:', projectId);
      console.log('User info:', {
        id: req.user?.id,
        email: req.user?.email,
        displayName: req.user?.displayName,
      });

      if (!localAdapterAllowed()) {
        if (req.file && req.file.path) {
          const confinedPath = confineDocumentPath(projectId, req.file.path);
          if (confinedPath && fs.existsSync(confinedPath)) {
            fs.unlinkSync(confinedPath);
          }
        }
        return res.status(503).json({
          success: false,
          ...storageUnavailablePayload(),
        });
      }

      const file = req.file;
      if (!file) {
        console.log('❌ No file uploaded in request.');
        console.log('Request body:', req.body);
        console.log('Request files:', req.files);
        return res.status(400).json({ success: false, error: 'No file uploaded' });
      }

      const projectDir = path.resolve(uploadDir, projectId);
      const stored = resolveInsideDirectory(
        projectDir,
        path.basename(file.filename || file.originalname)
      );
      const resolvedStoredPath = path.resolve(file.path);
      if (!resolvedStoredPath.startsWith(projectDir + path.sep)) {
        if (fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
        }
        return res.status(400).json({ success: false, error: 'Invalid upload path' });
      }
      file.path = stored.path && fs.existsSync(file.path) ? file.path : resolvedStoredPath;
      const confinedStoredPath = confineDocumentPath(projectId, file.path);
      if (!confinedStoredPath) {
        if (fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
        }
        return res.status(400).json({ success: false, error: 'Invalid upload path' });
      }
      file.path = confinedStoredPath;

      console.log('✅ File received:', {
        originalname: file.originalname,
        mimetype: file.mimetype,
        size: file.size,
        path: file.path,
        fieldname: file.fieldname,
      });

      // Save document metadata in DB
      const docMeta = {
        projectId,
        name: file.originalname,
        type: file.mimetype,
        size: file.size,
        path: file.path,
        uploadedAt: new Date(),
        uploadedBy: userId,
      };

      console.log('💾 Saving document metadata to projectContextStore:', docMeta);
      await projectContextStore.updateDocuments(projectId, docMeta, 'add', userId);
      console.log('✅ Document metadata saved successfully.');

      res.json({ success: true, document: docMeta });
    } catch (error) {
      if (mapConnectedWorkflowAuthError(error, res)) {
        return;
      }
      console.error('❌ Document upload failed:', error);
      console.error('Error stack:', error.stack);
      console.error('Error details:', {
        name: error.name,
        message: error.message,
        code: error.code,
      });
      res.status(500).json({ success: false, error: error.message });
    }
  }
);

// Get documents for a project
router.get('/documents/:projectId', auth, requireProjectAccess, async (req, res) => {
  try {
    const { projectId } = req.params;
    const userId = req.user.id;
    const context = await projectContextStore.getProjectContext(projectId, userId);
    res.json({ success: true, documents: context.documents });
  } catch (error) {
    if (mapConnectedWorkflowAuthError(error, res)) {
      return;
    }
    console.error('Error fetching documents:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
