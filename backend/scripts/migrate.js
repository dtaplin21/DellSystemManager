require('dotenv').config();
const { connectToDatabase, applyMigrations, pool } = require('../db');
const { prepareSchemaForStartup, resolveSchemaOwner } = require('../db/schemaOwner');

async function runMigrations() {
  try {
    await connectToDatabase();
    const owner = resolveSchemaOwner();
    if (owner === 'legacy') {
      await applyMigrations();
      console.log('Legacy migrations completed successfully');
    } else {
      await prepareSchemaForStartup(pool, applyMigrations);
      console.log('Supabase schema verified; legacy boot migrations were not executed');
    }
    process.exit(0);
  } catch (error) {
    console.error('Migration failed:', error);
    process.exitCode = 1;
    process.exit(1);
  }
}

runMigrations();
