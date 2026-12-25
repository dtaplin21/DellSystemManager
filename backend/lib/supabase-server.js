const {
  createAnonSupabaseClient,
  createAdminSupabaseClient,
  createUserScopedSupabaseClient,
  resolveAnonKey,
  resolveSupabaseUrl,
} = require('./supabase-clients');

const supabaseUrl = resolveSupabaseUrl();
const anonKey = resolveAnonKey();

if (!supabaseUrl || !anonKey) {
  throw new Error('Missing Supabase environment variables: SUPABASE_URL and an anon key are required');
}

// Default user-request table client uses the anon key. RLS applies with the caller JWT.
const supabase = createAnonSupabaseClient();

const getAuthenticatedUser = async (req) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { user: null, error: 'No token provided' };
    }

    const token = authHeader.split(' ')[1];
    const { data: { user }, error } = await supabase.auth.getUser(token);

    if (error || !user) {
      return { user: null, error: 'Invalid token' };
    }

    return { user, error: null };
  } catch (error) {
    console.error('Auth middleware error:', error);
    return { user: null, error: 'Authentication failed' };
  }
};

const requireAuth = async (req, res, next) => {
  const { user, error } = await getAuthenticatedUser(req);

  if (error || !user) {
    return res.status(401).json({
      error: 'Unauthorized',
      message: error || 'Authentication required'
    });
  }

  req.user = user;
  next();
};

module.exports = {
  supabase,
  getAuthenticatedUser,
  requireAuth,
  createAdminSupabaseClient,
  createAdminClient: createAdminSupabaseClient,
  createUserScopedSupabaseClient,
};
