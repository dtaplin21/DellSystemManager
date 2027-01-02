#!/usr/bin/env node

/**
 * Create a staging-only or local-CI test user in Supabase and the matching database.
 * Staging: CREATE_STAGING_TEST_USER=1 STAGING_SUPABASE_PROJECT_REF=...
 * Local CI: CREATE_LOCAL_CI_TEST_USER=1 with localhost Auth and database URLs.
 */

require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const testUserPassword = process.env.TEST_USER_PASSWORD;
const testUserEmail = process.env.TEST_USER_EMAIL;
const stagingProjectRef = (process.env.STAGING_SUPABASE_PROJECT_REF || '').trim();
const databaseUrl = process.env.DATABASE_URL || '';
const createStagingUser = process.env.CREATE_STAGING_TEST_USER === '1';
const createLocalCiUser = process.env.CREATE_LOCAL_CI_TEST_USER === '1';
const PRODUCTION_MARKERS = [
  'dellsystemmanager.vercel.app',
  'geosyntec-backend-ugea.onrender.com',
  'geosyntec-backend.onrender.com',
  'chfdozvsvltdmglcuoqf',
];
const PRODUCTION_SUPABASE_REF = 'chfdozvsvltdmglcuoqf';

function hostnameOf(value) {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch (_error) {
    return '';
  }
}

function isLocalHost(value) {
  const host = hostnameOf(value);
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

if (!createStagingUser && !createLocalCiUser) {
  console.error(
    '❌ Refusing to create a test user unless CREATE_STAGING_TEST_USER=1 or CREATE_LOCAL_CI_TEST_USER=1.'
  );
  process.exit(1);
}

if (createStagingUser && createLocalCiUser) {
  console.error('❌ Choose either staging or local CI test-user creation, not both.');
  process.exit(1);
}

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('❌ Missing Supabase credentials in .env file');
  process.exit(1);
}

if (!databaseUrl) {
  console.error('❌ Missing DATABASE_URL.');
  process.exit(1);
}

const loweredUrl = supabaseUrl.toLowerCase();
const loweredDatabaseUrl = databaseUrl.toLowerCase();
if (
  PRODUCTION_MARKERS.some(
    marker => loweredUrl.includes(marker) || loweredDatabaseUrl.includes(marker)
  )
) {
  console.error('❌ Refusing to create a test user against a production host.');
  process.exit(1);
}

if (createLocalCiUser) {
  if (!isLocalHost(supabaseUrl) || !isLocalHost(databaseUrl)) {
    console.error(
      '❌ Local CI test users can only be created on localhost Auth and database URLs.'
    );
    process.exit(1);
  }
} else {
  if (!stagingProjectRef) {
    console.error(
      '❌ Missing STAGING_SUPABASE_PROJECT_REF. Point this at the staging branch ref only.'
    );
    process.exit(1);
  }

  if (stagingProjectRef.toLowerCase() === PRODUCTION_SUPABASE_REF) {
    console.error('❌ Refusing to create a test user on the production Supabase project.');
    process.exit(1);
  }

  if (!loweredUrl.includes(stagingProjectRef.toLowerCase())) {
    console.error('❌ SUPABASE_URL does not match STAGING_SUPABASE_PROJECT_REF.');
    process.exit(1);
  }

  if (!loweredDatabaseUrl.includes(stagingProjectRef.toLowerCase())) {
    console.error('❌ DATABASE_URL does not match STAGING_SUPABASE_PROJECT_REF.');
    process.exit(1);
  }
}

if (!testUserEmail) {
  console.error('❌ Missing TEST_USER_EMAIL in environment');
  process.exit(1);
}

if (!testUserPassword) {
  console.error('❌ Missing TEST_USER_PASSWORD in environment');
  process.exit(1);
}

const { createClient } = require('@supabase/supabase-js');
const { db } = require('../db');
const { users } = require('../db/schema');
const { eq } = require('drizzle-orm');

const supabase = createClient(supabaseUrl, supabaseServiceKey);

async function findUserIdByEmail(email) {
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 100 });
    if (error) {
      throw error;
    }
    const found = (data.users || []).find(user => user.email === email);
    if (found) {
      return found.id;
    }
    if (!data.users || data.users.length < 100) {
      return null;
    }
  }
  return null;
}

async function ensureAuthUser(testUser) {
  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email: testUser.email,
    password: testUser.password,
    email_confirm: true,
    user_metadata: {
      display_name: testUser.displayName,
      company: testUser.company,
    },
  });

  if (!createError && created.user?.id) {
    return created.user.id;
  }

  const existingId = await findUserIdByEmail(testUser.email);
  if (!existingId) {
    throw new Error(createError?.message || 'Failed to create the test user in Supabase.');
  }

  const { error: updateError } = await supabase.auth.admin.updateUserById(existingId, {
    password: testUser.password,
    email_confirm: true,
    user_metadata: {
      display_name: testUser.displayName,
      company: testUser.company,
    },
  });
  if (updateError) {
    throw new Error(updateError.message);
  }
  return existingId;
}

async function ensureDatabaseUser(userId, testUser) {
  const existing = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (existing.length > 0) {
    return existing[0];
  }

  const [user] = await db
    .insert(users)
    .values({
      id: userId,
      email: testUser.email,
      displayName: testUser.displayName,
      company: testUser.company,
      subscription: 'basic',
      createdAt: new Date(),
    })
    .returning();
  return user;
}

async function createTestUser() {
  const testUser = {
    email: testUserEmail,
    password: testUserPassword,
    displayName: 'Test User',
    company: 'Test Company',
  };

  try {
    console.log('🔐 Creating test user in Supabase...');
    const userId = await ensureAuthUser(testUser);
    console.log('✅ User ready in Supabase:', userId);

    console.log('💾 Creating user in local database...');
    const user = await ensureDatabaseUser(userId, testUser);
    console.log('✅ User ready in local database:', user.id);
    console.log('\n🎉 Test user created successfully!');
    console.log('📧 Email:', testUser.email);
    console.log('\nYou can now log in with the password from TEST_USER_PASSWORD.');
  } catch (error) {
    console.error('❌ Error creating test user:', error);
    process.exitCode = 1;
  }
}

createTestUser().then(() => process.exit(process.exitCode || 0));
