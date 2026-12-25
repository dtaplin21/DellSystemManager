'use strict';

const { createClient } = require('@supabase/supabase-js');

function resolveSupabaseUrl() {
  return process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
}

function resolveAnonKey() {
  return (
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  );
}

function resolveServiceRoleKey() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || '';
}

function normalizeAccessToken(userAccessToken) {
  if (typeof userAccessToken !== 'string') {
    return '';
  }
  return userAccessToken.trim();
}

function createAnonSupabaseClient() {
  const supabaseUrl = resolveSupabaseUrl();
  const anonKey = resolveAnonKey();
  if (!supabaseUrl || !anonKey) {
    throw new Error('Supabase URL and anon key are required for user-scoped operations');
  }

  return createClient(supabaseUrl, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function createUserScopedSupabaseClient(userAccessToken) {
  const token = normalizeAccessToken(userAccessToken);
  if (!token) {
    throw new Error('User access token is required for user-scoped Supabase access');
  }

  const supabaseUrl = resolveSupabaseUrl();
  const anonKey = resolveAnonKey();
  if (!supabaseUrl || !anonKey) {
    throw new Error('Supabase URL and anon key are required for user-scoped operations');
  }

  return createClient(supabaseUrl, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
}

function createAdminSupabaseClient() {
  const supabaseUrl = resolveSupabaseUrl();
  const serviceRoleKey = resolveServiceRoleKey();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Supabase URL and service role key are required for admin operations');
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

module.exports = {
  resolveSupabaseUrl,
  resolveAnonKey,
  resolveServiceRoleKey,
  createAnonSupabaseClient,
  createUserScopedSupabaseClient,
  createAdminSupabaseClient,
};
