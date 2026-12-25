const { supabase, pool, queryWithRetry } = require('../db');
const config = require('../config/env');
const logger = require('../lib/logger');

function extractBearerToken(req) {
  const authorizationHeader = req.headers?.authorization;
  if (!authorizationHeader || typeof authorizationHeader !== 'string') {
    return null;
  }

  const match = authorizationHeader.match(/^Bearer\s+(\S.*)$/i);
  if (!match) {
    return null;
  }

  const token = match[1].trim();
  return token || null;
}

function isAuthDependencyFailure(error) {
  if (!error) {
    return false;
  }

  const message = String(error.message || '');
  return (
    message.includes('timeout') ||
    message.includes('fetch failed') ||
    error.code === 'UND_ERR_CONNECT_TIMEOUT' ||
    error.cause?.code === 'UND_ERR_CONNECT_TIMEOUT'
  );
}

const auth = async (req, res, next) => {
  try {
    logger.debug('[AUTH] Middleware invoked', {
      method: req.method,
      path: req.path,
      hasAuthorizationHeader: Boolean(req.headers?.authorization)
    });

    const token = extractBearerToken(req);

    if (!token) {
      logger.warn('[AUTH] Missing or malformed Authorization header');
      return res.status(401).json({
        message: 'Access denied. No token provided.',
        code: 'NO_TOKEN'
      });
    }

    let supabaseUser;
    let supabaseError;

    try {
      const result = await supabase.auth.getUser(token);
      supabaseUser = result.data?.user;
      supabaseError = result.error;

      if (supabaseError) {
        logger.error('[AUTH] Supabase getUser returned error', {
          errorMessage: supabaseError.message,
          errorStatus: supabaseError.status,
          errorCode: supabaseError.code,
          errorName: supabaseError.name
        });
      }
    } catch (fetchError) {
      if (isAuthDependencyFailure(fetchError)) {
        logger.error('[AUTH] Supabase connection timeout - this may be a network issue', {
          error: fetchError.message,
          code: fetchError.code,
          cause: fetchError.cause
        });

        return res.status(503).json({
          message: 'Authentication service unavailable. Please try again later.',
          code: 'AUTH_SERVICE_UNAVAILABLE'
        });
      }

      throw fetchError;
    }

    if (supabaseError) {
      if (isAuthDependencyFailure(supabaseError)) {
        return res.status(503).json({
          message: 'Authentication service unavailable. Please try again later.',
          code: 'AUTH_SERVICE_UNAVAILABLE'
        });
      }

      if (supabaseError.message?.includes('expired')) {
        return res.status(401).json({
          message: 'Token expired. Please refresh your session.',
          code: 'TOKEN_EXPIRED'
        });
      }

      if (supabaseError.message?.includes('invalid')) {
        return res.status(401).json({
          message: 'Invalid token. Please log in again.',
          code: 'INVALID_TOKEN'
        });
      }

      return res.status(401).json({
        message: 'Authentication failed.',
        code: 'AUTH_FAILED'
      });
    }

    if (!supabaseUser) {
      logger.warn('[AUTH] Token verification returned no user');
      return res.status(401).json({
        message: 'Invalid token. No user found.',
        code: 'NO_USER'
      });
    }

    logger.debug('[AUTH] Token verified with Supabase', { userId: supabaseUser.id });

    let userProfile;
    try {
      const result = await queryWithRetry(
        `SELECT id, email, display_name, company, subscription, is_admin, profile_image_url 
         FROM users 
         WHERE id = $1 
         LIMIT 1`,
        [supabaseUser.id],
        3
      );

      userProfile = result.rows[0] || null;
    } catch (dbError) {
      logger.error('[AUTH] Database query failed when fetching user profile after retries', {
        userId: supabaseUser.id,
        error: {
          message: dbError.message,
          code: dbError.code,
          stack: config.isDevelopment ? dbError.stack : undefined
        },
        poolState: {
          totalCount: pool.totalCount,
          idleCount: pool.idleCount,
          waitingCount: pool.waitingCount
        }
      });

      if (dbError.message.includes('timeout') ||
          dbError.message.includes('Connection terminated') ||
          dbError.message.includes('ECONNREFUSED') ||
          dbError.message.includes('ENOTFOUND')) {
        return res.status(503).json({
          message: 'Database connection timeout. Please try again.',
          code: 'DATABASE_TIMEOUT',
          retryable: true
        });
      }

      return res.status(500).json({
        message: 'Database error during authentication.',
        code: 'DATABASE_ERROR'
      });
    }

    if (!userProfile) {
      logger.info('[AUTH] User not found in database, auto-creating user record', {
        userId: supabaseUser.id,
        email: supabaseUser.email
      });

      try {
        const insertResult = await queryWithRetry(
          `INSERT INTO users (id, email, display_name, company, subscription, profile_image_url, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
           RETURNING id, email, display_name, company, subscription, is_admin, profile_image_url`,
          [
            supabaseUser.id,
            supabaseUser.email || '',
            supabaseUser.user_metadata?.display_name ||
            supabaseUser.user_metadata?.full_name ||
            supabaseUser.email?.split('@')[0] ||
            'User',
            supabaseUser.user_metadata?.company || null,
            supabaseUser.user_metadata?.subscription || 'basic',
            supabaseUser.user_metadata?.avatar_url ||
            supabaseUser.user_metadata?.profile_image_url ||
            null
          ],
          2
        );

        userProfile = insertResult.rows[0];
        logger.info('[AUTH] User auto-created successfully', { userId: userProfile.id });
      } catch (insertError) {
        logger.error('[AUTH] Failed to auto-create user in database', {
          userId: supabaseUser.id,
          error: {
            message: insertError.message,
            code: insertError.code,
            stack: config.isDevelopment ? insertError.stack : undefined
          }
        });

        return res.status(401).json({
          message: 'User not found in database and failed to create user record',
          code: 'USER_NOT_FOUND'
        });
      }
    }

    req.user = {
      id: supabaseUser.id,
      email: supabaseUser.email,
      displayName: userProfile.display_name || supabaseUser.user_metadata?.display_name || supabaseUser.email?.split('@')[0],
      company: userProfile.company || supabaseUser.user_metadata?.company || null,
      subscription: userProfile.subscription || supabaseUser.user_metadata?.subscription || 'basic',
      isAdmin: userProfile.is_admin || false,
      profileImageUrl: userProfile.profile_image_url || supabaseUser.user_metadata?.avatar_url || null
    };

    logger.debug('[AUTH] Authentication successful', {
      userId: req.user.id,
      isAdmin: req.user.isAdmin,
      subscription: req.user.subscription
    });

    return next();
  } catch (error) {
    logger.error('[AUTH] Middleware error', {
      error: {
        message: error.message,
        stack: config.isDevelopment ? error.stack : undefined
      }
    });

    if (isAuthDependencyFailure(error)) {
      return res.status(503).json({
        message: 'Authentication service unavailable. Please try again later.',
        code: 'AUTH_SERVICE_UNAVAILABLE'
      });
    }

    return res.status(500).json({
      message: 'Server error during authentication.',
      code: 'SERVER_ERROR'
    });
  }
};

module.exports = { auth };
