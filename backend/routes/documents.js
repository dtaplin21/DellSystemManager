const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { auth } = require('../middlewares/auth');
const { requireProjectAccess } = require('../middlewares/projectAccess');
const { findOwnedProject } = require('../middlewares/recordAccess');
const { db } = require('../db/index');
const { documents, projects } = require('../db/schema');
const { eq, and } = require('drizzle-orm');
const documentService = require('../services/documentService');
const { confineDocumentPath } = require('../utils/projectUploadPath');
const {
  failClosedUploadGate,
  localAdapterAllowed,
  storageUnavailablePayload,
} = require('../services/documentStorageAdapter');

function discardConfinedUpload(projectId, filePath) {
  const confinedPath = confineDocumentPath(projectId, filePath);
  if (confinedPath && fs.existsSync(confinedPath)) {
    fs.unlinkSync(confinedPath);
  }
}

function rejectUnavailableDurableStorage(req, res) {
  const files = Array.isArray(req.files) ? req.files : [];
  files.forEach((file) => {
    if (file && file.path) {
      discardConfinedUpload(req.params && req.params.projectId, file.path);
    }
  });
  const payload = storageUnavailablePayload();
  return res.status(503).json(payload);
}

async function loadOwnedDocument(documentId, userId) {
  const [document] = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId));

  if (!document) {
    return null;
  }

  const projectId = document.projectId || document.project_id;
  const project = await findOwnedProject(projectId, userId);
  if (!project) {
    return null;
  }

  return { document, project };
}

// Simple validation function
const validateObjectId = (id) => {
  return id && typeof id === 'string' && id.length > 0;
};

const uploadRoot = path.resolve(__dirname, '../uploads');

function projectUploadDirectory(projectId) {
  if (typeof projectId !== 'string') {
    return null;
  }
  const safeProjectId = projectId.trim();
  if (
    !safeProjectId ||
    safeProjectId.includes('/') ||
    safeProjectId.includes('\\') ||
    safeProjectId.includes('..') ||
    safeProjectId.includes('\0')
  ) {
    return null;
  }

  const projectDir = path.resolve(uploadRoot, safeProjectId);
  if (projectDir === uploadRoot || !projectDir.startsWith(uploadRoot + path.sep)) {
    return null;
  }
  return projectDir;
}

// Configure multer for file uploads. Isolated non-production tests keep this
// confined local adapter. Production / required-durable uploads never reach
// diskStorage because failClosedUploadGate runs first.
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!localAdapterAllowed()) {
      return cb(new Error('STORAGE_UNAVAILABLE'));
    }
    const projectDir = projectUploadDirectory(req.params && req.params.projectId);
    if (!projectDir) {
      return cb(new Error('Invalid project ID'));
    }
    if (!fs.existsSync(uploadRoot)) {
      fs.mkdirSync(uploadRoot, { recursive: true });
    }
    if (!fs.existsSync(projectDir)) {
      fs.mkdirSync(projectDir, { recursive: true });
    }
    cb(null, projectDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1E9)}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const allowedFileTypes = ['.pdf', '.xls', '.xlsx', '.doc', '.docx', '.txt', '.csv'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedFileTypes.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, Excel, Word, text, and CSV files are allowed.'));
    }
  }
});

// Download document — registered before /:projectId so "download" is not captured as a project id
router.get('/download/:documentId', auth, async (req, res, next) => {
  try {
    const { documentId } = req.params;

    if (!validateObjectId(documentId)) {
      return res.status(400).json({ message: 'Invalid document ID' });
    }

    const owned = await loadOwnedDocument(documentId, req.user.id);
    if (!owned) {
      return res.status(404).json({ message: 'Document not found' });
    }

    const { document } = owned;
    const documentProjectId = document.projectId || document.project_id;
    const confinedPath = confineDocumentPath(documentProjectId, document.path);

    if (!confinedPath || !fs.existsSync(confinedPath)) {
      return res.status(404).json({ message: 'File not found on server' });
    }

    const ext = path.extname(document.name).toLowerCase();
    let contentType = 'application/octet-stream';

    switch (ext) {
      case '.pdf':
        contentType = 'application/pdf';
        break;
      case '.xlsx':
        contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        break;
      case '.xls':
        contentType = 'application/vnd.ms-excel';
        break;
      case '.docx':
        contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        break;
      case '.doc':
        contentType = 'application/msword';
        break;
      case '.txt':
        contentType = 'text/plain';
        break;
      case '.csv':
        contentType = 'text/csv';
        break;
    }

    res.setHeader('Content-Type', contentType);

    const isPreview = !req.query.download;
    if (isPreview) {
      res.setHeader('Content-Disposition', `inline; filename="${document.name}"`);
    } else {
      res.setHeader('Content-Disposition', `attachment; filename="${document.name}"`);
    }

    const fileStream = fs.createReadStream(confinedPath);
    fileStream.pipe(res);
  } catch (error) {
    console.error('Error downloading document:', error);
    next(error);
  }
});

// Get all documents for a project
router.get('/:projectId', auth, requireProjectAccess, async (req, res, next) => {
  try {
    const { projectId } = req.params;
    
    // Validate project ID
    if (!validateObjectId(projectId)) {
      return res.status(400).json({ message: 'Invalid project ID' });
    }
    
    // Verify project belongs to user
    const [project] = await db
      .select()
      .from(projects)
      .where(and(
        eq(projects.id, projectId),
        eq(projects.userId, req.user.id)
      ));
    
    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }
    
    // Get documents with text content
    const projectDocuments = await db
      .select()
      .from(documents)
      .where(eq(documents.projectId, projectId));
    
    // Enhance documents with text content if missing
    const enhancedDocuments = await Promise.all(
      projectDocuments.map(async (doc) => {
        // If text content is missing, try to extract it
        if (!doc.textContent && doc.path) {
          const confinedPath = confineDocumentPath(projectId, doc.path);
          if (!confinedPath) {
            return doc;
          }
          try {
            console.log(`📄 Extracting missing text content for: ${doc.name}`);
            const extractedText = await documentService.extractTextFromFile(confinedPath);
            if (extractedText) {
              // Update the document in database
              await db
                .update(documents)
                .set({ textContent: extractedText })
                .where(eq(documents.id, doc.id));
              
              return {
                ...doc,
                textContent: extractedText
              };
            }
          } catch (extractError) {
            console.warn(`⚠️ Failed to extract text for ${doc.name}:`, extractError.message);
          }
        }
        return doc;
      })
    );

    const displayUploadedBy = req.user.displayName || req.user.email || req.user.id;
    const documentsForCaller = enhancedDocuments.map((doc) => {
      const storedUploader = doc.uploadedBy || doc.uploaded_by;
      if (storedUploader === req.user.id) {
        return {
          ...doc,
          uploadedBy: displayUploadedBy,
          uploaded_by: displayUploadedBy,
        };
      }
      return doc;
    });
    
    res.status(200).json(documentsForCaller);
  } catch (error) {
    next(error);
  }
});

// Upload documents
router.post('/:projectId/upload', auth, requireProjectAccess, failClosedUploadGate, upload.array('documents', 5), async (req, res, next) => {
  console.log('=== Documents Upload Request Received ===');
  console.log('Request headers:', {
    'content-type': req.headers['content-type'],
    'authorization': req.headers.authorization ? 'Bearer [HIDDEN]' : 'none',
    'user-agent': req.headers['user-agent']
  });
  console.log('Request body keys:', Object.keys(req.body || {}));
  console.log('Request files count:', req.files ? req.files.length : 0);
  
  try {
    const { projectId } = req.params;
    console.log('Project ID:', projectId);
    console.log('User info:', {
      id: req.user?.id,
      email: req.user?.email,
      displayName: req.user?.displayName
    });
    
    // Validate project ID
    if (!validateObjectId(projectId)) {
      console.log('❌ Invalid project ID:', projectId);
      return res.status(400).json({ message: 'Invalid project ID' });
    }
    
    // Verify project belongs to user
    console.log('🔍 Verifying project ownership...');
    const [project] = await db
      .select()
      .from(projects)
      .where(and(
        eq(projects.id, projectId),
        eq(projects.userId, req.user.id)
      ));
    
    if (!project) {
      console.log('❌ Project not found or user not authorized');
      return res.status(404).json({ message: 'Project not found' });
    }
    console.log('✅ Project verified:', project.name);

    if (!localAdapterAllowed()) {
      return rejectUnavailableDurableStorage(req, res);
    }
    
    // Handle uploaded files
    if (!req.files || req.files.length === 0) {
      console.log('❌ No files uploaded in request');
      console.log('Request body:', req.body);
      return res.status(400).json({ message: 'No files uploaded' });
    }
    
    console.log('✅ Files received:', req.files.map(f => ({
      originalname: f.originalname,
      mimetype: f.mimetype,
      size: f.size,
      fieldname: f.fieldname
    })));
    
    const uploadedDocuments = [];
    
    // Save file info to database and extract text content
    for (const file of req.files) {
      console.log('💾 Saving file to database:', file.originalname);
      
      const confinedUploadPath = confineDocumentPath(projectId, file.path);
      if (!confinedUploadPath) {
        return res.status(400).json({ message: 'Invalid upload path' });
      }

      // Extract text content from the uploaded file
      let textContent = '';
      try {
        console.log('📄 Extracting text content from:', file.originalname);
        textContent = await documentService.extractTextFromFile(confinedUploadPath);
        console.log('✅ Text extraction successful, length:', textContent.length);
      } catch (extractError) {
        console.warn('⚠️ Text extraction failed for:', file.originalname, extractError.message);
        textContent = ''; // Empty if extraction fails
      }
      
      const newDocument = {
        id: uuidv4(),
        projectId,
        name: file.originalname,
        type: file.mimetype,
        size: file.size,
        path: confinedUploadPath,
        uploadedAt: new Date(),
        uploadedBy: req.user.id,
        textContent: textContent, // Store extracted text content
      };
      
      const [document] = await db
        .insert(documents)
        .values(newDocument)
        .returning();
      
      uploadedDocuments.push(document);
      console.log('✅ File saved with text content:', file.originalname);
      
      // Trigger plan geometry extraction if document is a plan or specification
      const documentType = file.originalname.toLowerCase();
      const isPlanDocument = documentType.includes('plan') || 
                            documentType.includes('spec') || 
                            documentType.includes('specification') ||
                            documentType.includes('drawing') ||
                            documentType.includes('site');
      
      if (isPlanDocument) {
        try {
          const complianceOperationsService = require('../services/complianceOperationsService');
          // Extract plan geometry asynchronously (don't block response)
          complianceOperationsService.extractPlanGeometry(
            projectId,
            [document.id],
            {
              autoRegister: false,
              authorization: req.headers.authorization,
              authorizationHeader: req.headers.authorization,
              userId: req.user && req.user.id,
            }
          ).catch(err => {
            console.warn('[DOCUMENTS] Plan geometry extraction failed (non-blocking):', err.message);
          });
          console.log('✅ Triggered plan geometry extraction for:', file.originalname);
        } catch (err) {
          console.warn('[DOCUMENTS] Could not trigger plan geometry extraction:', err.message);
        }
      }
    }
    
    console.log('🎉 All files uploaded successfully:', uploadedDocuments.length);
    res.status(200).json({ 
      message: 'Files uploaded successfully',
      documents: uploadedDocuments
    });
  } catch (error) {
    console.error('❌ Documents upload failed:', error);
    console.error('Error stack:', error.stack);
    console.error('Error details:', {
      name: error.name,
      message: error.message,
      code: error.code
    });
    next(error);
  }
});

// Delete document
router.delete('/:documentId', auth, async (req, res, next) => {
  try {
    const { documentId } = req.params;
    
    // Validate document ID
    if (!validateObjectId(documentId)) {
      return res.status(400).json({ message: 'Invalid document ID' });
    }
    
    // Get document
    const [document] = await db
      .select({
        id: documents.id,
        projectId: documents.projectId,
        path: documents.path
      })
      .from(documents)
      .where(eq(documents.id, documentId));
    
    if (!document) {
      return res.status(404).json({ message: 'Document not found' });
    }
    
    // Verify project belongs to user
    const [project] = await db
      .select()
      .from(projects)
      .where(and(
        eq(projects.id, document.projectId),
        eq(projects.userId, req.user.id)
      ));
    
    if (!project) {
      return res.status(404).json({ message: 'Document not found' });
    }
    
    // Delete file from storage only when the stored path stays inside the owned project directory
    const confinedPath = confineDocumentPath(document.projectId, document.path);
    if (confinedPath && fs.existsSync(confinedPath)) {
      fs.unlinkSync(confinedPath);
    }
    
    // Delete document from database
    await db
      .delete(documents)
      .where(eq(documents.id, documentId));
    
    res.status(200).json({ message: 'Document deleted successfully' });
  } catch (error) {
    next(error);
  }
});

// Analyze documents with AI
router.post('/:projectId/analyze', auth, requireProjectAccess, async (req, res, next) => {
  try {
    const { projectId } = req.params;
    const { documentIds, question } = req.body;
    
    // Validate inputs
    if (!validateObjectId(projectId)) {
      return res.status(400).json({ message: 'Invalid project ID' });
    }
    
    if (!documentIds || !Array.isArray(documentIds) || documentIds.length === 0) {
      return res.status(400).json({ message: 'Document IDs are required' });
    }
    
    if (!question || question.trim().length === 0) {
      return res.status(400).json({ message: 'Question is required' });
    }
    
    // Verify project belongs to user
    const [project] = await db
      .select()
      .from(projects)
      .where(and(
        eq(projects.id, projectId),
        eq(projects.userId, req.user.id)
      ));
    
    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }
    
    // Get documents
    const documentsToAnalyze = await db
      .select()
      .from(documents)
      .where(and(
        eq(documents.projectId, projectId),
        // Add document ID filter if needed
      ));
    
    if (documentsToAnalyze.length === 0) {
      return res.status(404).json({ message: 'No documents found for analysis' });
    }
    
    // Here you would integrate with your AI service
    // For now, return a placeholder response
    res.status(200).json({
      analysis: {
        question,
        answer: 'AI analysis would be performed here.',
        documents: documentsToAnalyze.map(doc => doc.name),
        timestamp: new Date().toISOString()
      }
    });
  } catch (error) {
    next(error);
  }
});

// Test endpoint to check document text content
router.get('/:projectId/test-text', auth, requireProjectAccess, async (req, res, next) => {
  try {
    const { projectId } = req.params;
    
    // Validate project ID
    if (!validateObjectId(projectId)) {
      return res.status(400).json({ message: 'Invalid project ID' });
    }
    
    // Verify project belongs to user
    const [project] = await db
      .select()
      .from(projects)
      .where(and(
        eq(projects.id, projectId),
        eq(projects.userId, req.user.id)
      ));
    
    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }
    
    // Get documents with text content info
    const projectDocuments = await db
      .select()
      .from(documents)
      .where(eq(documents.projectId, projectId));
    
    const documentsWithTextInfo = projectDocuments.map(doc => ({
      id: doc.id,
      name: doc.name,
      hasTextContent: !!doc.textContent,
      textContentLength: doc.textContent ? doc.textContent.length : 0,
      hasPath: !!doc.path,
      type: doc.type,
      size: doc.size
    }));
    
    res.status(200).json({
      projectId,
      totalDocuments: documentsWithTextInfo.length,
      documentsWithText: documentsWithTextInfo.filter(d => d.hasTextContent).length,
      documentsWithoutText: documentsWithTextInfo.filter(d => !d.hasTextContent).length,
      documents: documentsWithTextInfo
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
