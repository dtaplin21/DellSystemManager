'use strict';

const { SECRET_MARKERS } = require('./synthetic-store');
const { SENTINEL_DATABASE_URL, SENTINEL_DB } = require('./isolation-guard');

function bodyText(response) {
  if (response && response.text) return response.text;
  try {
    return JSON.stringify(response && response.body);
  } catch (error) {
    return '';
  }
}

function assertNoResourceLeak(response) {
  const text = bodyText(response);
  SECRET_MARKERS.forEach((marker) => {
    expect(text).not.toContain(marker);
  });
}

function assertUnauthorized(response) {
  expect(response.status).toBe(401);
  assertNoResourceLeak(response);
}

function assertNotFoundProject(response) {
  expect(response.status).toBe(404);
  expect(response.body).toEqual(expect.objectContaining({ message: 'Project not found' }));
  assertNoResourceLeak(response);
}

function assertDeniedNotFound(response) {
  expect(response.status).toBe(404);
  assertNoResourceLeak(response);
}

function assertNoBusinessOps(audit) {
  expect(audit.businessOps).toEqual([]);
  expect(audit.serviceCalls).toEqual([]);
  expect(audit.openaiCalls || []).toEqual([]);
  expect(audit.flaskCalls || []).toEqual([]);
  expect(audit.stripeCalls || []).toEqual([]);
}

function collectLogText(entries) {
  return (entries || [])
    .map((entry) => {
      if (typeof entry === 'string') return entry;
      try {
        return JSON.stringify(entry);
      } catch (error) {
        return String(entry);
      }
    })
    .join('\n');
}

function assertNoSecretPrefixLeak(text, secrets) {
  const haystack = String(text || '');
  (secrets || []).forEach((secret) => {
    if (!secret) return;
    const prefix20 = String(secret).substring(0, 20);
    const prefix50 = String(secret).substring(0, 50);
    expect(haystack).not.toContain(prefix20);
    expect(haystack).not.toContain(prefix50);
    expect(haystack).not.toContain(secret);
  });
  expect(haystack).not.toContain(SENTINEL_DATABASE_URL.substring(0, 20));
  expect(haystack).not.toContain('postgresql://phase2_authz');
  expect(haystack).not.toContain(SENTINEL_DB);
}

function databaseMetadataNeedles() {
  return [
    'DATABASE_URL',
    'startsWith',
    'postgresql://',
    'phase2_authz_disposable_mock',
    '127.0.0.1',
    'hostname',
    'connectionParameters',
    'information_schema',
    'column_name',
    'db_version',
    'PostgreSQL',
  ];
}

function assertNoDatabaseMetadata(response) {
  const text = bodyText(response);
  databaseMetadataNeedles().forEach((needle) => {
    expect(text).not.toContain(needle);
  });
  if (response.body && typeof response.body === 'object') {
    expect(response.body.environment).toBeUndefined();
    expect(response.body.pool).toBeUndefined();
    expect(response.body.diagnostics).toBeUndefined();
    expect(response.body.database).toBeUndefined();
    expect(JSON.stringify(response.body)).not.toMatch(/stack/i);
  }
}

module.exports = {
  bodyText,
  assertNoResourceLeak,
  assertUnauthorized,
  assertNotFoundProject,
  assertDeniedNotFound,
  assertNoBusinessOps,
  collectLogText,
  assertNoSecretPrefixLeak,
  assertNoDatabaseMetadata,
  databaseMetadataNeedles,
};
