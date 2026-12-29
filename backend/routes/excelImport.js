const express = require('express');
const multer = require('multer');
const { validate: isUuid } = require('uuid');
const { auth } = require('../middlewares/auth');
const { requireProjectAccess } = require('../middlewares/projectAccess');
const { uploadLimiter } = require('../middlewares/rateLimiter');
const excelImport = require('../services/excelFormImport');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
}).single('file');

const handle = work => async (req, res) => {
  try {
    if (req.params.importId && !isUuid(req.params.importId)) {
      return res.status(404).json({ message: 'Import not found' });
    }
    return res.json(await work(req));
  } catch (error) {
    if (!error.expose && error.code !== 'PROJECT_NOT_FOUND') {
      console.error('[EXCEL IMPORT]', error.message || error.code || 'import failed');
    }
    return res
      .status(error.status || 500)
      .json({ message: error.expose ? error.message : 'The import failed. Nothing was saved.' });
  }
};

const readFile = (req, res, next) =>
  upload(req, res, error => {
    if (error) {
      return res.status(400).json({
        message:
          error.code === 'LIMIT_FILE_SIZE'
            ? 'The file is larger than 10 MB.'
            : 'The upload failed.',
      });
    }
    if (!req.file || !/\.(xlsx|xlsm)$/i.test(req.file.originalname)) {
      return res.status(400).json({
        message: 'Choose an .xlsx file. Older .xls files need to be saved as .xlsx first.',
      });
    }
    return next();
  });

// 1. Upload: read the file and suggest a form for each table. No forms or panels are saved.
router.post(
  '/:projectId',
  auth,
  requireProjectAccess,
  uploadLimiter,
  readFile,
  handle(req =>
    excelImport.analyze({
      file: req.file,
      projectId: req.projectId,
      userId: req.user.id,
      authorizationHeader: req.headers.authorization,
    })
  )
);

// 2. Preview again after the user changes a column.
router.post(
  '/:projectId/:importId/preview',
  auth,
  requireProjectAccess,
  handle(req => excelImport.preview(req.params.importId, req.projectId, req.user.id, req.body))
);

// 3. Save the forms and panels.
router.post(
  '/:projectId/:importId/commit',
  auth,
  requireProjectAccess,
  handle(req =>
    excelImport.commit(
      req.params.importId,
      req.projectId,
      req.user.id,
      req.body,
      req.user.isAdmin === true || req.user.subscription === 'premium'
    )
  )
);

module.exports = router;
