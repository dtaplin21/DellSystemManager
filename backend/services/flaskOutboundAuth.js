'use strict';

/**
 * Outbound Authorization for backend-to-Flask calls.
 * HTTP paths forward the caller Bearer token. Workers forward a token stored
 * on the job. Production never maps user_id to synthetic test tokens.
 */

const ISOLATED_USER_TOKENS = Object.freeze({
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa': 'synthetic-owner-a-token',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb': 'synthetic-owner-b-token',
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc': 'synthetic-collaborator-c-token',
});

function isolatedHarnessEnabled() {
  return process.env.PHASE2_AUTHZ_ISOLATED === '1' && process.env.NODE_ENV !== 'production';
}

function stripBearer(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const match = trimmed.match(/^Bearer\s+(\S.*)$/i);
  if (match) {
    return match[1].trim() || null;
  }
  return trimmed;
}

function tokenFromJobData(jobData) {
  if (!jobData || typeof jobData !== 'object') {
    return null;
  }
  return (
    stripBearer(jobData.authorization) ||
    stripBearer(jobData.Authorization) ||
    stripBearer(jobData.authToken) ||
    stripBearer(jobData.auth_token) ||
    stripBearer(jobData.authorizationHeader) ||
    null
  );
}

function resolveOutboundFlaskToken({
  authorizationHeader,
  authToken,
  userId,
  jobData,
} = {}) {
  const fromHeader = stripBearer(authorizationHeader);
  if (fromHeader) {
    return fromHeader;
  }

  const fromExplicit = stripBearer(authToken);
  if (fromExplicit) {
    return fromExplicit;
  }

  const fromJob = tokenFromJobData(jobData);
  if (fromJob) {
    return fromJob;
  }

  const serviceToken = stripBearer(
    process.env.AI_SERVICE_AUTH_TOKEN || process.env.FLASK_SERVICE_TOKEN || ''
  );
  if (serviceToken) {
    return serviceToken;
  }

  // Worker jobs must carry a caller or service token. Isolated user_id mapping
  // is not an Authorization source for queued automation jobs.
  if (jobData && typeof jobData === 'object') {
    return null;
  }

  // Isolated harness only: HTTP/service callers without a header may use a
  // synthetic token. Production never maps user_id to synthetic tokens.
  if (isolatedHarnessEnabled()) {
    if (userId && ISOLATED_USER_TOKENS[userId]) {
      return ISOLATED_USER_TOKENS[userId];
    }
    return 'isolated-flask-outbound';
  }

  return null;
}

function flaskJsonHeaders(options = {}) {
  const token = resolveOutboundFlaskToken(options);
  const headers = {
    'Content-Type': 'application/json',
    ...(options.extraHeaders || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function requireFlaskAuthorization(options = {}) {
  const headers = flaskJsonHeaders(options);
  if (!headers.Authorization) {
    const error = new Error('Authorization required for AI service call');
    error.status = 401;
    error.code = 'FLASK_AUTH_REQUIRED';
    throw error;
  }
  return headers;
}

module.exports = {
  isolatedHarnessEnabled,
  resolveOutboundFlaskToken,
  flaskJsonHeaders,
  requireFlaskAuthorization,
  stripBearer,
};
