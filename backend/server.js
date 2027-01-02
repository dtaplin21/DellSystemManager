const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const { WebSocketServer } = require('ws');
const config = require('./config/env');
const logger = require('./lib/logger');
const {
  generalLimiter,
  authLimiter,
  aiLimiter,
  uploadLimiter,
} = require('./middlewares/rateLimiter');
const { attachRateLimitIdentity } = require('./middlewares/rateLimitIdentity');
const { setupWebSocketServer } = require('./services/websocket');
const { connectToDatabase, applyMigrations, pool } = require('./db');
const { isOpenAIConfigured, initAIServices } = require('./services/ai-connector');
const ModelMonitor = require('./services/mlMonitor');

const SERVICE_NAME = 'GeoSynth QC Pro Backend';
const SERVICE_VERSION = '1.0.0';

// Initialize Express app
const app = express();
app.disable('x-powered-by');

function resolveTrustProxy() {
  const configured = process.env.TRUST_PROXY;
  if (configured === 'false' || configured === '0') {
    return false;
  }
  if (configured && /^\d+$/.test(configured)) {
    return Number(configured);
  }
  if (configured) {
    return configured;
  }
  if (config.isProduction || process.env.RENDER) {
    return 1;
  }
  return false;
}

app.set('trust proxy', resolveTrustProxy());

// Middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

const defaultAllowedOrigins = [
  'https://dellsystemmanager.vercel.app',
  'http://localhost:3000',
  'http://localhost:3001',
];

function resolveAllowedOrigins() {
  const isolated = String(process.env.CORS_ISOLATED || '').trim() === '1';
  const origins = new Set(
    isolated ? ['http://localhost:3000', 'http://localhost:3001'] : defaultAllowedOrigins
  );
  const configured = config.cors && config.cors.origin;
  if (typeof configured === 'string' && configured.trim() && configured.trim() !== '*') {
    configured.split(',').forEach(value => {
      const origin = value.trim();
      if (origin && origin !== '*') {
        origins.add(origin);
      }
    });
  }
  return origins;
}

app.use(
  cors({
    origin: function (origin, callback) {
      // Allow requests with no origin (mobile apps, Postman, curl, etc.)
      if (!origin) {
        return callback(null, true);
      }

      if (resolveAllowedOrigins().has(origin)) {
        return callback(null, true);
      }

      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'x-vercel-protection-bypass',
      'x-vercel-set-bypass-cookie',
    ],
  })
);

const httpLoggingStream = {
  write: message => {
    const trimmed = message.trim();
    if (!trimmed) {
      return;
    }

    if (config.isProduction) {
      logger.info('HTTP request', { message: trimmed });
      return;
    }

    logger.debug('HTTP request', { message: trimmed });
  },
};

app.use(
  config.isProduction
    ? morgan('combined', { stream: httpLoggingStream })
    : morgan('dev', { stream: httpLoggingStream })
);
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));
app.use((req, res, next) => {
  if (req.originalUrl && req.originalUrl.startsWith('/api/payments/webhook')) {
    return next();
  }
  return express.json({ limit: '50mb' })(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cookieParser());

// Identify signed-in users before limiting so shared proxy IPs do not collapse buckets.
app.use('/api', attachRateLimitIdentity);
app.use('/api', generalLimiter);

// Backend server should not handle root requests - only API routes
// Root requests should go directly to gateway server on port 5000

// API health check endpoint - must be before other API routes
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: SERVICE_NAME,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: SERVICE_VERSION,
  });
});

// Setup API routes with specific rate limiters
app.use('/api/auth', authLimiter, require('./routes/auth'));
app.use('/api/ai', aiLimiter, require('./routes/ai'));
app.use('/api/mobile', uploadLimiter, require('./routes/mobile'));
app.use('/api/documents', uploadLimiter, require('./routes/documents'));
app.use('/api/projects', require('./routes/projects'));
app.use('/api/telemetry', require('./routes/telemetry'));
app.use('/api/panels', require('./routes/panels'));
app.use('/api/qc-data', require('./routes/qc-data'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/ai-automation', require('./routes/ai-automation'));
app.use('/api/panel-layout', require('./routes/panelLayout'));
app.use('/api/panel-requirements', require('./routes/panelRequirements'));
app.use('/api/handwriting', require('./routes/handwriting'));
app.use('/api/system', require('./routes/api/system'));
app.use('/api/connected-workflow', require('./routes/connected-workflow'));
app.use('/api/asbuilt', require('./routes/asbuilt'));
app.use('/api/forms', require('./routes/forms'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/document-processing', require('./routes/documentProcessing'));
app.use('/api/compliance', require('./routes/complianceOperations'));
app.use('/api/excel-import', require('./routes/excelImport'));
logger.debug('Routes registered', {
  routes: [
    '/api/connected-workflow',
    '/api/asbuilt',
    '/api/document-processing',
    '/api/compliance',
    '/api/excel-import',
  ],
});

// Error handler
app.use((err, req, res, next) => {
  logger.error('Unhandled application error', {
    path: req.path,
    method: req.method,
    error: {
      name: err.name,
      code: err.code,
      status: err.status,
      message: err.message,
      stack: config.isDevelopment ? err.stack : undefined,
    },
  });
  res.status(500).json({
    message: 'Something went wrong!',
    error: config.isDevelopment ? err.message : undefined,
  });
});

// Health check endpoint - moved here after pool import
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// Global error handlers for unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled promise rejection', {
    reason:
      reason instanceof Error
        ? { message: reason.message, stack: config.isDevelopment ? reason.stack : undefined }
        : reason,
    promise,
  });
});

process.on('uncaughtException', error => {
  logger.error('Uncaught exception', {
    error: {
      message: error.message,
      stack: error.stack,
    },
  });
  // Gracefully shutdown the server
  process.exit(1);
});

// Start the server
async function startServer() {
  // Check environment configuration
  if (!config.secrets.firebaseApiKey) {
    logger.warn('Firebase credentials are missing. Google authentication will not be available.');
  }

  if (!config.secrets.stripe) {
    logger.warn('STRIPE_SECRET_KEY is not set. Stripe functionality will not work.');
  }

  if (!config.secrets.jwt) {
    logger.warn('JWT_SECRET is not provided. Tokens will not be signed securely.');
  }

  if (!(config.supabase && config.supabase.jwtSecret) && !config.secrets.jwt) {
    logger.warn('No JWT secret is configured. Signed-in rate limits will fall back to client IP.');
  }

  try {
    // Connect and migrate before accepting traffic. Fail closed on database errors.
    try {
      await connectToDatabase();
      logger.info('Connected to PostgreSQL database');

      await applyMigrations();

      if (!global.mlMonitor) {
        const mlMonitor = new ModelMonitor();
        mlMonitor.start();
        global.mlMonitor = mlMonitor;
        logger.info('Model monitor initialized');
      }
    } catch (dbError) {
      logger.error('Database connection failed', {
        error: {
          message: dbError.message,
          stack: config.isDevelopment ? dbError.stack : undefined,
        },
      });
      process.exit(1);
    }

    // Start HTTP server on port 8003 (avoiding conflicts with gateway on 8000 and panel service on 8001)
    const server = app.listen(config.port, '0.0.0.0', () => {
      logger.info(`Server running on http://0.0.0.0:${config.port}`);
    });

    // Initialize WebSocket server - only once
    if (!global.wsServer) {
      const wss = new WebSocketServer({ server, path: '/ws' });
      setupWebSocketServer(wss);
      global.wsServer = wss;
      logger.info('WebSocket server initialized');
    }

    // Initialize AI services if OpenAI API key is available
    let aiServiceAvailable = false;
    let openaiServiceAvailable = false;

    try {
      await initAIServices();
      aiServiceAvailable = true;
      openaiServiceAvailable = isOpenAIConfigured();

      if (!openaiServiceAvailable) {
        logger.warn('OpenAI API key not configured. AI features may be limited.');
      }
    } catch (error) {
      logger.warn('AI service initialisation failed. AI analysis features may be unavailable.', {
        error: {
          message: error.message,
          stack: config.isDevelopment ? error.stack : undefined,
        },
      });
    }

    logger.info('AI services status', { aiServiceAvailable, openaiServiceAvailable });

    // Initialize job queue (for background automation jobs)
    let jobQueueAvailable = false;
    try {
      const jobQueue = require('./services/jobQueue');
      await jobQueue.initialize();
      jobQueueAvailable = true;
      logger.info('Job queue initialized successfully');
    } catch (error) {
      const jobQueue = require('./services/jobQueue');
      const retrying = jobQueue.startRecovery();
      logger.warn(
        retrying
          ? 'Job queue initialization failed. Retrying in the background until Redis is available.'
          : 'Job queue initialization failed. Background automation jobs will not be available.',
        {
          error: {
            message: error.message,
            hint: 'Ensure Redis is running and REDIS_URL or REDIS_HOST is configured',
          },
        }
      );
    }
  } catch (error) {
    logger.error('Failed to start server', {
      error: {
        message: error.message,
        stack: error.stack,
      },
    });
    process.exit(1);
  }
}

// Export only what's needed
module.exports = app;

// Start server only if this is the main module
if (require.main === module) {
  startServer();
}
