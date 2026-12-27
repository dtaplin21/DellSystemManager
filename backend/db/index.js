const { drizzle } = require('drizzle-orm/node-postgres');
const { Pool } = require('pg');
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const schema = require('./schema');
const config = require('../config/env');
const logger = require('../lib/logger');

// Parse connection string
let connectionString = config.databaseUrl;

// Connection mode selector (from environment variable)
const connectionMode = process.env.SUPABASE_CONNECTION_MODE || 'auto'; // 'auto', 'pooler', 'direct'
logger.info('Supabase connection mode', { mode: connectionMode });

// Helper function to modify connection string port
function modifyConnectionPort(connString, newPort) {
  try {
    const url = new URL(connString);
    url.port = newPort.toString();
    return url.toString();
  } catch (error) {
    // If not a URL, try to replace port in connection string
    return connString.replace(/:\d+(\/|$)/, `:${newPort}$1`);
  }
}

// Helper function to get port from connection string
function getConnectionPort(connString) {
  try {
    const url = new URL(connString);
    return parseInt(url.port || '5432', 10);
  } catch (error) {
    // Try to extract port from connection string format
    const match = connString.match(/:(\d+)(\/|$)/);
    return match ? parseInt(match[1], 10) : 5432;
  }
}

function isLocalDatabaseHost(connString) {
  try {
    const host = new URL(connString).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch (error) {
    return /localhost|127\.0\.0\.1/.test(String(connString || ''));
  }
}

function resolvePoolSsl(connString) {
  if (process.env.PGSSLMODE === 'disable' || isLocalDatabaseHost(connString)) {
    return false;
  }
  return { rejectUnauthorized: false };
}

// Helper function to test connection with a specific port
async function testConnectionWithPort(connString, port, timeoutMs = 5000) {
  const testConnString = modifyConnectionPort(connString, port);
  const testPool = new Pool({
    connectionString: testConnString,
    ssl: resolvePoolSsl(testConnString),
    max: 1,
    min: 0,
    connectionTimeoutMillis: timeoutMs
  });
  
  try {
    const client = await Promise.race([
      testPool.connect(),
      new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Connection timeout')), timeoutMs)
      )
    ]);
    
    // Test a simple query
    await client.query('SELECT 1');
    client.release();
    await testPool.end();
    return true;
  } catch (error) {
    try {
      await testPool.end();
    } catch {}
    return false;
  }
}

// Determine which port to use based on connection mode
async function determineConnectionPort(connString) {
  const currentPort = getConnectionPort(connString);
  
  // If mode is explicitly set, use that
  if (connectionMode === 'direct') {
    logger.info('Using direct connection mode (port 5432)');
    return modifyConnectionPort(connString, 5432);
  }
  
  if (connectionMode === 'pooler') {
    logger.info('Using pooler connection mode (port 6543)');
    return modifyConnectionPort(connString, 6543);
  }
  
  // Auto mode: try current port first, then fallback
  logger.info('Auto mode: testing connection ports', { currentPort });
  
  // If current port is 6543, test it first
  if (currentPort === 6543) {
    logger.debug('Testing pooler port (6543) first');
    const poolerWorks = await testConnectionWithPort(connString, 6543, 3000);
    
    if (poolerWorks) {
      logger.info('✅ Pooler port (6543) is accessible, using pooler connection');
      return modifyConnectionPort(connString, 6543);
    }
    
    logger.warn('⚠️ Pooler port (6543) failed, testing direct port (5432)');
    const directWorks = await testConnectionWithPort(connString, 5432, 3000);
    
    if (directWorks) {
      logger.info('✅ Direct port (5432) is accessible, using direct connection');
      return modifyConnectionPort(connString, 5432);
    }
    
    logger.error('❌ Both ports failed, using original connection string');
    return connString;
  }
  
  // If current port is 5432, test it first
  if (currentPort === 5432) {
    logger.debug('Testing direct port (5432) first');
    const directWorks = await testConnectionWithPort(connString, 5432, 3000);
    
    if (directWorks) {
      logger.info('✅ Direct port (5432) is accessible, using direct connection');
      return modifyConnectionPort(connString, 5432);
    }
    
    logger.warn('⚠️ Direct port (5432) failed, testing pooler port (6543)');
    const poolerWorks = await testConnectionWithPort(connString, 6543, 3000);
    
    if (poolerWorks) {
      logger.info('✅ Pooler port (6543) is accessible, using pooler connection');
      return modifyConnectionPort(connString, 6543);
    }
    
    logger.error('❌ Both ports failed, using original connection string');
    return connString;
  }
  
  // Unknown port, use as-is
  logger.warn('Unknown port in connection string, using as-is', { port: currentPort });
  return connString;
}

// Validate connection string format
function validateConnectionString(connString) {
  if (!connString) {
    throw new Error('DATABASE_URL is not configured');
  }
  
  try {
    const url = new URL(connString);
    if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
      throw new Error(`Invalid database protocol: ${url.protocol}. Expected postgresql:// or postgres://`);
    }
    
    // Log connection details (masked for security)
    const maskedUrl = `${url.protocol}//${url.hostname}:${url.port || '5432'}/${url.pathname.split('/')[1] || 'unknown'}`;
    logger.info('Database connection string validated', {
      host: url.hostname,
      port: url.port || '5432',
      database: url.pathname.split('/')[1] || 'unknown',
      maskedUrl: maskedUrl
    });
    
    return true;
  } catch (error) {
    if (error instanceof TypeError) {
      // Not a URL, might be a connection string format
      logger.warn('Connection string is not a URL format, assuming PostgreSQL connection string');
      return true;
    }
    throw new Error(`Invalid DATABASE_URL format: ${error.message}`);
  }
}

// Validate connection string format
try {
  validateConnectionString(connectionString);
} catch (error) {
  logger.error('Database connection string validation failed', {
    error: error.message
  });
  throw error;
}

// Determine optimal connection string (synchronously for manual modes, async for auto)
let finalConnectionString = connectionString;

if (connectionMode === 'direct') {
  finalConnectionString = modifyConnectionPort(connectionString, 5432);
  logger.info('Using direct connection mode (port 5432)');
} else if (connectionMode === 'pooler') {
  finalConnectionString = modifyConnectionPort(connectionString, 6543);
  logger.info('Using pooler connection mode (port 6543)');
} else {
  // Auto mode - start with current port, will test and switch if needed
  logger.info('Auto mode: will test ports on first connection attempt', {
    currentPort: getConnectionPort(connectionString)
  });
  finalConnectionString = connectionString;
}

// Initialize PostgreSQL pool for direct database access
// Use the initial connection string (will be optimized on first connection in auto mode)
const pool = new Pool({
  connectionString: finalConnectionString,
  ssl: resolvePoolSsl(finalConnectionString),
  max: 10, // Increased to handle concurrent requests
  min: 0, // Start with 0 to avoid startup failures if DB is temporarily unavailable
  idleTimeoutMillis: 30000, // 30 seconds - shorter timeout to detect dead connections faster
  connectionTimeoutMillis: 60000, // 60 seconds - increased for Render cold starts (can take 30-60s)
  application_name: 'dell-system-manager',
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000, // Send keep-alive after 10 seconds
  maxUses: 1000, // Close and replace a connection after it has been used 1000 times
  allowExitOnIdle: true // Allow the pool to close idle connections
});

// Track if we've optimized the connection string
let connectionOptimized = connectionMode !== 'auto';
let optimizedConnectionString = finalConnectionString;

// Optimize connection string on first use (for auto mode)
async function optimizeConnectionIfNeeded() {
  if (connectionOptimized) {
    return optimizedConnectionString;
  }
  
  logger.info('Auto mode: optimizing connection port...');
  try {
    optimizedConnectionString = await determineConnectionPort(connectionString);
    connectionOptimized = true;
    
    const finalPort = getConnectionPort(optimizedConnectionString);
    logger.info('✅ Connection optimized', {
      port: finalPort,
      mode: finalPort === 6543 ? 'pooler' : finalPort === 5432 ? 'direct' : 'custom'
    });
    
    // Update pool connection string by recreating it
    // Note: We can't change the connection string of an existing pool,
    // but we'll use the optimized string for new connections via queryWithRetry
    return optimizedConnectionString;
  } catch (error) {
    logger.warn('Failed to optimize connection, using original', {
      error: error.message
    });
    connectionOptimized = true; // Don't retry optimization
    return connectionString;
  }
}

// Log the initial connection configuration
const initialPort = getConnectionPort(finalConnectionString);
logger.info('PostgreSQL connection pool initialized', {
  port: initialPort,
  mode: connectionMode,
  host: (() => {
    try {
      return new URL(finalConnectionString).hostname;
    } catch {
      return 'unknown';
    }
  })()
});

// Add error handler for the pool
pool.on('error', (err) => {
  logger.error('Unexpected error on idle PostgreSQL client', {
    error: {
      code: err.code,
      message: err.message,
      stack: config.isDevelopment ? err.stack : undefined
    }
  });
});

// Add connection handler
pool.on('connect', (client) => {
  logger.debug('PostgreSQL client connected', {
    host: client.connectionParameters.host,
    database: client.connectionParameters.database
  });
  // Set statement timeout to prevent long-running queries
  client.query('SET statement_timeout = 30000').catch(err => {
    logger.warn('Failed to set statement timeout on new connection', { error: err.message });
  });
});

// Add acquire handler
pool.on('acquire', (client) => {
  logger.debug('PostgreSQL client acquired from pool', {
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount
  });
});

// Add remove handler
pool.on('remove', (client) => {
  logger.debug('PostgreSQL client removed from pool', {
    host: client?.connectionParameters?.host,
    database: client?.connectionParameters?.database,
    reason: 'Connection closed or removed'
  });
});

// Add error handler for connection errors
pool.on('error', (err, client) => {
  logger.error('Unexpected error on idle PostgreSQL client', {
    error: {
      code: err.code,
      message: err.message,
      stack: config.isDevelopment ? err.stack : undefined
    },
    poolState: {
      totalCount: pool.totalCount,
      idleCount: pool.idleCount,
      waitingCount: pool.waitingCount
    }
  });
});

// Connection pool health check
function getPoolHealth() {
  return {
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
    healthy: pool.totalCount > 0 || pool.idleCount > 0
  };
}

// Reset connection pool if stuck
async function resetPool() {
  try {
    logger.warn('Resetting connection pool due to stuck state');
    await pool.end();
    // Note: We can't recreate the pool here as it's exported, but this will help
    // The pool will be recreated on next query attempt
  } catch (error) {
    logger.error('Error resetting pool', { error: error.message });
  }
}

// Test database connectivity
async function testDatabaseConnection(timeoutMs = 5000) {
  return new Promise(async (resolve) => {
    const timeout = setTimeout(() => {
      resolve({
        success: false,
        error: 'Connection test timed out',
        duration: timeoutMs
      });
    }, timeoutMs);
    
    const startTime = Date.now();
    try {
      const client = await pool.connect();
      const testResult = await client.query('SELECT NOW() as current_time, version() as db_version');
      const duration = Date.now() - startTime;
      client.release();
      clearTimeout(timeout);
      
      resolve({
        success: true,
        duration,
        currentTime: testResult.rows[0].current_time,
        version: testResult.rows[0].db_version.substring(0, 50)
      });
    } catch (error) {
      const duration = Date.now() - startTime;
      clearTimeout(timeout);
      resolve({
        success: false,
        error: error.message,
        code: error.code,
        duration
      });
    }
  });
}

// Connection retry helper with exponential backoff, early failure detection, and port optimization
async function queryWithRetry(queryText, params = [], maxRetries = 3) {
  let lastError;
  let consecutiveFailures = 0;
  
  // Optimize connection on first use (for auto mode)
  if (!connectionOptimized && connectionMode === 'auto') {
    await optimizeConnectionIfNeeded();
  }
  
  // Check pool health first
  const poolHealth = getPoolHealth();
  if (pool.waitingCount > 5) {
    logger.warn('High number of waiting connections, pool may be stuck', {
      poolState: poolHealth
    });
  }
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // Validate connection pool health before query
      if (pool.totalCount === 0 && pool.idleCount === 0) {
        logger.debug('Connection pool is empty, will create new connection');
      }
      
      // Use optimized connection string if available and different from pool's connection string
      let queryPool = pool;
      if (connectionOptimized && optimizedConnectionString !== finalConnectionString) {
        // Create a temporary pool with optimized connection string for this query
        const optimizedPool = new Pool({
          connectionString: optimizedConnectionString,
          ssl: resolvePoolSsl(optimizedConnectionString),
          max: 1,
          connectionTimeoutMillis: 10000
        });
        
        try {
          const result = await Promise.race([
            optimizedPool.query(queryText, params),
            new Promise((_, reject) => 
              setTimeout(() => reject(new Error('Query timeout')), 90000) // Increased from 25000 to 90000 for cold starts
            )
          ]);
          await optimizedPool.end();
          return result;
        } catch (optError) {
          try {
            await optimizedPool.end();
          } catch {}
          // Fall through to use original pool
        }
      }
      
      // Add query timeout to prevent hanging
      const queryPromise = queryPool.query(queryText, params);
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('Query timeout after 90 seconds')), 90000); // Increased from 25000 to 90000 for cold starts
      });
      
      const result = await Promise.race([queryPromise, timeoutPromise]);
      
      // Success - reset failure counter
      consecutiveFailures = 0;
      return result;
    } catch (error) {
      lastError = error;
      consecutiveFailures++;
      
      // Check if it's a connection/timeout error that might be retryable
      const isRetryable = 
        error.message.includes('timeout') ||
        error.message.includes('Connection terminated') ||
        error.message.includes('ECONNREFUSED') ||
        error.message.includes('ENOTFOUND') ||
        error.message.includes('Query timeout') ||
        error.code === 'ETIMEDOUT' ||
        error.code === 'ECONNRESET' ||
        error.code === 'ECONNREFUSED';
      
      // On first failure in auto mode, try to optimize connection
      if (attempt === 1 && !connectionOptimized && connectionMode === 'auto' && isRetryable) {
        logger.warn('First connection attempt failed, optimizing connection port...');
        try {
          await optimizeConnectionIfNeeded();
          // Continue to retry with potentially optimized connection
        } catch (optError) {
          logger.warn('Connection optimization failed, continuing with original', {
            error: optError.message
          });
        }
      }
      
      // Early failure detection: if first attempt fails with clear unreachable error, fail fast
      if (attempt === 1 && (error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND')) {
        logger.error('Database appears unreachable, failing fast', {
          error: error.message,
          code: error.code,
          poolState: getPoolHealth()
        });
        throw error;
      }
      
      if (!isRetryable || attempt === maxRetries) {
        // Not retryable or max retries reached
        logger.error('Database query failed after retries', {
          attempt,
          maxRetries,
          error: error.message,
          code: error.code,
          poolState: getPoolHealth(),
          query: queryText.substring(0, 100) + '...'
        });
        throw error;
      }
      
      // Calculate exponential backoff delay: 500ms, 1000ms, 2000ms (increased from 100-400ms)
      const delay = Math.min(500 * Math.pow(2, attempt - 1), 2000);
      logger.warn(`Database query failed (attempt ${attempt}/${maxRetries}), retrying in ${delay}ms`, {
        error: error.message,
        code: error.code,
        query: queryText.substring(0, 100) + '...',
        poolState: getPoolHealth()
      });
      
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  
  throw lastError;
}

const db = drizzle(pool, { schema });

// User-facing Supabase client uses the anon key. Service role is reserved for admin factories.
const supabaseUrl = config.supabase.url;
const anonKey = config.supabase.anonKey;

if (!supabaseUrl || !anonKey) {
  throw new Error('Supabase URL and anon key are required for user-scoped operations');
}

const supabase = createClient(supabaseUrl, anonKey, {
  auth: {
    persistSession: false
  }
});

function normalizeUserAccessToken(userAccessToken) {
  if (typeof userAccessToken !== 'string') {
    return '';
  }
  return userAccessToken.trim();
}

// User-scoped client: anon key plus caller JWT. Never falls back to a privileged client.
function createUserScopedSupabaseClient(userAccessToken) {
  const token = normalizeUserAccessToken(userAccessToken);
  if (!token) {
    throw new Error('User access token is required for user-scoped Supabase access');
  }

  if (!supabaseUrl || !anonKey) {
    throw new Error('Supabase URL and anon key are required for user-scoped operations');
  }

  return createClient(supabaseUrl, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  });
}

function createAdminSupabaseClient() {
  const adminKey = config.supabase.serviceRoleKey;
  if (!supabaseUrl || !adminKey) {
    throw new Error('Supabase URL and service role key are required for admin operations');
  }

  return createClient(supabaseUrl, adminKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });
}

async function connectToDatabase() {
  try {
    // Test the connection without creating a persistent client
    const client = await pool.connect();
    logger.info('Successfully connected to PostgreSQL database', {
      host: client.connectionParameters.host,
      database: client.connectionParameters.database,
      port: client.connectionParameters.port,
      ssl: client.connectionParameters.ssl ? 'enabled' : 'disabled'
    });
    
    // Test a simple query for readiness
    const testResult = await client.query('SELECT NOW() as current_time');
    logger.debug('Database readiness check succeeded', {
      currentTime: testResult.rows[0].current_time
    });
    
    client.release(); // Release the test connection immediately
    return db;
  } catch (error) {
    logger.error('Failed to connect to PostgreSQL database', {
      error: {
        code: error.code,
        message: error.message,
        stack: config.isDevelopment ? error.stack : undefined
      }
    });
    throw error;
  }
}

/**
 * Calculate SHA-256 hash of migration file content
 */
function calculateMigrationChecksum(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * Ensure migration tracking table exists (bootstrap)
 */
async function ensureMigrationTrackingTable(client) {
  try {
    // Check if table exists
    const tableCheck = await client.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'schema_migrations'
      );
    `);
    
    if (!tableCheck.rows[0].exists) {
      logger.info('Creating migration tracking table...');
      const trackingTableSql = `
        CREATE TABLE schema_migrations (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          migration_name VARCHAR(255) UNIQUE NOT NULL,
          migration_file VARCHAR(255) NOT NULL,
          applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          applied_by VARCHAR(100) DEFAULT 'system',
          checksum VARCHAR(64),
          execution_time_ms INTEGER,
          success BOOLEAN DEFAULT true,
          error_message TEXT,
          retry_count INTEGER DEFAULT 0,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
        
        CREATE INDEX idx_schema_migrations_name ON schema_migrations(migration_name);
        CREATE INDEX idx_schema_migrations_applied_at ON schema_migrations(applied_at DESC);
      `;
      
      await client.query(trackingTableSql);
      logger.info('✅ Migration tracking table created');
    }
  } catch (error) {
    logger.error('Failed to create migration tracking table', {
      error: { message: error.message }
    });
    throw error; // Can't proceed without tracking table
  }
}

/**
 * Get list of all migration files from migrations directory
 */
async function getMigrationFiles() {
  const migrationsDir = path.join(__dirname, 'migrations');
  const files = await fs.readdir(migrationsDir);
  
  // Filter to only .sql files and sort by filename
  const migrationFiles = files
    .filter(file => file.endsWith('.sql'))
    .sort(); // Natural sort will work for numbered files
  
  return migrationFiles.map(file => ({
    filename: file,
    path: path.join(migrationsDir, file),
    name: file.replace('.sql', '') // Migration name without extension
  }));
}

/**
 * Get list of already applied migrations.
 * Query failure must throw. Returning [] would treat every file as pending
 * and re-run committed migrations.
 */
async function getAppliedMigrations(client) {
  try {
    const result = await client.query(`
      SELECT migration_name, migration_file, checksum, success, error_message, retry_count
      FROM schema_migrations
      WHERE success = true
      ORDER BY migration_name;
    `);
    return result.rows;
  } catch (error) {
    logger.error('Failed to query applied migrations', {
      error: { message: error.message }
    });
    throw error;
  }
}

/**
 * Record migration as applied.
 * Recording failure must throw so a committed migration cannot silently re-run.
 */
async function recordMigrationSuccess(client, migration, checksum, executionTimeMs) {
  try {
    await client.query(`
      INSERT INTO schema_migrations (
        migration_name, migration_file, checksum, execution_time_ms, success, applied_by
      ) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (migration_name) 
      DO UPDATE SET
        checksum = EXCLUDED.checksum,
        execution_time_ms = EXCLUDED.execution_time_ms,
        success = true,
        error_message = NULL,
        retry_count = schema_migrations.retry_count + 1,
        applied_at = NOW();
    `, [
      migration.name,
      migration.filename,
      checksum,
      executionTimeMs,
      true,
      'system'
    ]);
  } catch (error) {
    logger.error('Failed to record migration success', {
      migration: migration.name,
      error: { message: error.message }
    });
    throw error;
  }
}

/**
 * Record migration failure.
 * Recording failure must throw so the runner cannot continue as if the
 * failed file was tracked.
 */
async function recordMigrationFailure(client, migration, checksum, error, executionTimeMs) {
  try {
    await client.query(`
      INSERT INTO schema_migrations (
        migration_name, migration_file, checksum, execution_time_ms, success, error_message, retry_count
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (migration_name) 
      DO UPDATE SET
        checksum = EXCLUDED.checksum,
        execution_time_ms = EXCLUDED.execution_time_ms,
        success = false,
        error_message = EXCLUDED.error_message,
        retry_count = schema_migrations.retry_count + 1;
    `, [
      migration.name,
      migration.filename,
      checksum,
      executionTimeMs,
      false,
      error.message.substring(0, 1000), // Limit error message length
      1
    ]);
  } catch (recordError) {
    logger.error('Failed to record migration failure', {
      migration: migration.name,
      error: { message: recordError.message }
    });
    throw recordError;
  }
}

/**
 * Apply database migrations with tracking
 */
async function applyMigrations() {
  const client = await pool.connect();
  
  try {
    logger.info('Starting database migrations with tracking system...');
    
    // Step 1: Ensure migration tracking table exists
    await ensureMigrationTrackingTable(client);
    
    // Step 2: Get all migration files
    const migrationFiles = await getMigrationFiles();
    logger.info(`Found ${migrationFiles.length} migration files`);
    
    // Step 3: Get already applied migrations
    const appliedMigrations = await getAppliedMigrations(client);
    const appliedNames = new Set(appliedMigrations.map(m => m.migration_name));
    logger.info(`Found ${appliedMigrations.length} already applied migrations`);
    
    // Step 4: Filter to only unapplied migrations
    const pendingMigrations = migrationFiles.filter(m => !appliedNames.has(m.name));
    
    if (pendingMigrations.length === 0) {
      logger.info('✅ All migrations are up to date');
      return;
    }
    
    logger.info(`Applying ${pendingMigrations.length} pending migrations...`);
    
    // Step 5: Apply each pending migration. Stop on the first failure.
    for (const migration of pendingMigrations) {
      const startTime = Date.now();
      let migrationSql = '';
      let checksum = '';
      let committed = false;
      
      try {
        logger.info(`Applying migration: ${migration.filename}`);
        
        // Read migration file
        migrationSql = await fs.readFile(migration.path, 'utf8');
        checksum = calculateMigrationChecksum(migrationSql);
        
        // Check if this migration was previously attempted but failed
        const previousAttempt = appliedMigrations.find(m => m.migration_name === migration.name);
        if (previousAttempt && !previousAttempt.success) {
          logger.warn(`Retrying previously failed migration: ${migration.filename}`, {
            previousError: previousAttempt.error_message,
            retryCount: previousAttempt.retry_count
          });
        }
        
        // Execute migration within a transaction
        await client.query('BEGIN');
        try {
          await client.query(migrationSql);
          await client.query('COMMIT');
          committed = true;
        } catch (migrationError) {
          try {
            await client.query('ROLLBACK');
          } catch (rollbackError) {
            logger.error('Failed to rollback migration transaction', {
              migration: migration.filename,
              error: { message: rollbackError.message }
            });
          }
          throw migrationError;
        }

        const executionTimeMs = Date.now() - startTime;

        // Record success after commit. A recording failure must stop startup
        // so a committed migration cannot silently re-run.
        await recordMigrationSuccess(client, migration, checksum, executionTimeMs);

        logger.info(`✅ Migration applied successfully: ${migration.filename} (${executionTimeMs}ms)`);
      } catch (error) {
        const executionTimeMs = Date.now() - startTime;
        
        if (!checksum) {
          try {
            migrationSql = await fs.readFile(migration.path, 'utf8');
            checksum = migrationSql ? calculateMigrationChecksum(migrationSql) : '';
          } catch (readError) {
            logger.warn(`Could not read migration file for checksum: ${migration.filename}`);
          }
        }

        // Record failure only when this file did not commit. A committed file
        // whose success row could not be written must not be marked failed.
        if (!committed) {
          await recordMigrationFailure(client, migration, checksum, error, executionTimeMs);
        }
        
        logger.error(`❌ Migration failed: ${migration.filename}`, {
          error: {
            message: error.message,
            code: error.code,
            hint: error.hint,
            position: error.position
          },
          hint: 'Check the error message above. You may need to manually fix the database state.'
        });
        
        throw error;
      }
    }
    
    // Step 6: Report summary
    const finalApplied = await getAppliedMigrations(client);
    const failedMigrations = await client.query(`
      SELECT migration_name, error_message, retry_count
      FROM schema_migrations
      WHERE success = false
      ORDER BY migration_name;
    `);
    
    logger.info('Migration summary', {
      totalMigrations: migrationFiles.length,
      applied: finalApplied.length,
      failed: failedMigrations.rows.length,
      pending: migrationFiles.length - finalApplied.length - failedMigrations.rows.length
    });
    
    if (failedMigrations.rows.length > 0) {
      logger.warn('Some migrations failed', {
        failed: failedMigrations.rows.map(m => ({
          name: m.migration_name,
          error: m.error_message,
          retries: m.retry_count
        }))
      });
    }
    
    logger.info('✅ Database migrations completed');
  } catch (error) {
    logger.error('Failed to apply database migrations', {
      error: {
        code: error.code,
        message: error.message,
        stack: config.isDevelopment ? error.stack : undefined
      }
    });
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Get migration status for debugging/admin
 */
async function getMigrationStatus() {
  const client = await pool.connect();
  try {
    const allMigrations = await getMigrationFiles();
    const appliedMigrations = await getAppliedMigrations(client);
    const failedMigrations = await client.query(`
      SELECT migration_name, error_message, retry_count, applied_at
      FROM schema_migrations
      WHERE success = false
      ORDER BY migration_name;
    `);
    
    const appliedNames = new Set(appliedMigrations.map(m => m.migration_name));
    const pending = allMigrations.filter(m => !appliedNames.has(m.name));
    
    return {
      total: allMigrations.length,
      applied: appliedMigrations.length,
      pending: pending.length,
      failed: failedMigrations.rows.length,
      migrations: allMigrations.map(m => ({
        name: m.name,
        file: m.filename,
        status: appliedNames.has(m.name) ? 'applied' : 'pending',
        applied: appliedMigrations.find(a => a.migration_name === m.name)?.applied_at,
        failed: failedMigrations.rows.find(f => f.migration_name === m.name)
      })),
      failed: failedMigrations.rows
    };
  } finally {
    client.release();
  }
}

module.exports = {
  db,
  supabase,
  createUserScopedSupabaseClient,
  createAdminSupabaseClient,
  connectToDatabase,
  applyMigrations,
  getMigrationStatus,
  pool,
  queryWithRetry,
  getPoolHealth,
  resetPool,
  testDatabaseConnection
};
