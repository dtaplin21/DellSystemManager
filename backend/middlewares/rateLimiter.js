const rateLimit = require('express-rate-limit');
const logger = require('../lib/logger');
const { rateLimitKey } = require('./rateLimitIdentity');

function requestPath(req) {
  const original = typeof req.originalUrl === 'string' ? req.originalUrl.split('?')[0] : '';
  const path = typeof req.path === 'string' ? req.path : '';
  return { original, path };
}

function isHealthRequest(req) {
  const { original, path } = requestPath(req);
  return (
    original === '/api/health' ||
    original === '/health' ||
    path === '/api/health' ||
    path === '/health'
  );
}

function isStripeWebhookRequest(req) {
  const { original, path } = requestPath(req);
  return (
    original === '/api/payments/webhook' ||
    original.startsWith('/api/payments/webhook/') ||
    path === '/api/payments/webhook' ||
    path === '/payments/webhook'
  );
}

/**
 * General API rate limiter
 * Limits: 600 requests per 15 minutes per signed-in user or IP
 * Sized for authenticated dashboard reads and forms polling.
 * Stripe webhook traffic is skipped here and authenticated by signature verification.
 */
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX || '600', 10), // 600 requests per window per signed-in user or IP
  keyGenerator: rateLimitKey,
  message: {
    error: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many requests, please try again later.',
    retryAfter: '15 minutes'
  },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  handler: (req, res) => {
    logger.warn('[RATE_LIMIT] Rate limit exceeded', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userAgent: req.get('user-agent')
    });
    res.status(429).json({
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests, please try again later.',
      retryAfter: '15 minutes'
    });
  },
  skip: (req) => {
    // Skip rate limiting for health checks
    if (req.path === '/api/health' || req.path === '/health' || isHealthRequest(req)) {
      return true;
    }
    // Stripe webhook must not 429 solely because the general UI budget is exhausted.
    // Signature verification remains the webhook authenticator.
    if (isStripeWebhookRequest(req)) {
      return true;
    }
    return false;
  }
});

/**
 * Strict rate limiter for authentication endpoints
 * Limits: 5 requests per 15 minutes per IP
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_AUTH_MAX || '5', 10), // Limit each IP to 5 requests per windowMs
  message: {
    error: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many authentication attempts, please try again later.',
    retryAfter: '15 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('[RATE_LIMIT] Auth rate limit exceeded', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userAgent: req.get('user-agent')
    });
    res.status(429).json({
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many authentication attempts, please try again later.',
      retryAfter: '15 minutes'
    });
  }
});

/**
 * AI endpoint rate limiter
 * Limits: 40 requests per hour per signed-in user or IP
 */
const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: parseInt(process.env.RATE_LIMIT_AI_MAX || '40', 10),
  keyGenerator: rateLimitKey,
  message: {
    error: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many AI requests, please try again later.',
    retryAfter: '1 hour'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('[RATE_LIMIT] AI rate limit exceeded', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userAgent: req.get('user-agent')
    });
    res.status(429).json({
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many AI requests, please try again later.',
      retryAfter: '1 hour'
    });
  }
});

/**
 * File upload rate limiter
 * Limits: 20 uploads per hour per signed-in user or IP
 * GET reads on /api/documents and /api/mobile are skipped so listing is not treated as upload abuse.
 */
const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: parseInt(process.env.RATE_LIMIT_UPLOAD_MAX || '20', 10),
  keyGenerator: rateLimitKey,
  message: {
    error: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many file uploads, please try again later.',
    retryAfter: '1 hour'
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('[RATE_LIMIT] Upload rate limit exceeded', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userAgent: req.get('user-agent')
    });
    res.status(429).json({
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many file uploads, please try again later.',
      retryAfter: '1 hour'
    });
  },
  skip: (req) => {
    // Document and mobile GETs are authenticated UI reads, not uploads.
    return req.method === 'GET' || req.method === 'HEAD';
  }
});

module.exports = {
  generalLimiter,
  authLimiter,
  aiLimiter,
  uploadLimiter
};
