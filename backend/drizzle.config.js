const path = require('path');

// Load repo-root .env when present. Existing process.env values win.
try {
  require('dotenv').config({
    path: path.resolve(__dirname, '..', '.env'),
  });
} catch (_error) {
  // dotenv is optional when DATABASE_URL is already provided by the environment.
}

const databaseUrl =
  typeof process.env.DATABASE_URL === 'string' ? process.env.DATABASE_URL.trim() : '';

if (!databaseUrl) {
  throw new Error(
    'DATABASE_URL is required to load backend/drizzle.config.js. Set DATABASE_URL in the environment or in the repository-root .env file.'
  );
}

module.exports = {
  out: './drizzle',
  schema: './db/schema.js',
  dialect: 'postgresql',
  dbCredentials: {
    // drizzle-kit >= 0.21 uses `url`; `connectionString` preserves the previous field name.
    url: databaseUrl,
    connectionString: databaseUrl,
  },
};
