'use strict';

const fs = require('fs');
const path = require('path');
const { assertIsolatedHarness } = require('./helpers/isolation-guard');

const ROOT = path.resolve(__dirname, '../..');

const ADMIN_OR_OPERATOR_PREFIXES = ['scripts/', 'backend/scripts/'];

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function isAdminOrOperator(relativePath) {
  return ADMIN_OR_OPERATOR_PREFIXES.some((prefix) => relativePath.startsWith(prefix));
}

function extractNamedFunction(source, functionName) {
  const start = source.search(new RegExp(`function\\s+${functionName}\\s*\\(`));
  if (start < 0) {
    return '';
  }
  const braceStart = source.indexOf('{', start);
  if (braceStart < 0) {
    return '';
  }
  let depth = 0;
  for (let index = braceStart; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, index + 1);
      }
    }
  }
  return source.slice(start);
}

function stripFunctionBodies(source) {
  let output = '';
  let index = 0;
  while (index < source.length) {
    const remaining = source.slice(index);
    const functionMatch = remaining.match(/\bfunction\b[\s\S]*?\{/);
    const arrowMatch = remaining.match(/=>\s*\{/);
    let match = null;
    if (functionMatch && arrowMatch) {
      match = functionMatch.index <= arrowMatch.index ? functionMatch : arrowMatch;
    } else {
      match = functionMatch || arrowMatch;
    }
    if (!match) {
      output += remaining;
      break;
    }
    const absoluteStart = index + match.index;
    output += source.slice(index, absoluteStart);
    const braceStart = source.indexOf('{', absoluteStart);
    let depth = 0;
    let cursor = braceStart;
    for (; cursor < source.length; cursor += 1) {
      if (source[cursor] === '{') depth += 1;
      if (source[cursor] === '}') {
        depth -= 1;
        if (depth === 0) {
          cursor += 1;
          break;
        }
      }
    }
    output += '/* stripped-function */';
    index = cursor;
  }
  return output;
}

function moduleScopeServiceRoleClient(source) {
  const moduleScope = stripFunctionBodies(source);
  return (
    /createClient\s*\([\s\S]{0,200}(SUPABASE_SERVICE_ROLE_KEY|serviceRoleKey|supabaseServiceKey)/.test(moduleScope) ||
    /=\s*createClient\s*\(\s*[^,]+,\s*(supabaseServiceKey|serviceRoleKey)/.test(moduleScope)
  );
}

describe('P3-T10 source scan of user-request service-role table clients', () => {
  beforeAll(() => {
    assertIsolatedHarness();
  });

  test('P3-T10 user-request files do not construct SUPABASE_SERVICE_ROLE_KEY table clients', () => {
    const hits = [];

    const dbIndex = read('backend/db/index.js');
    if (/serviceRoleKey\s*\|\|\s*config\.supabase\.anonKey/.test(dbIndex)) {
      hits.push({ file: 'backend/db/index.js', pattern: 'shared client prefers serviceRoleKey over anonKey' });
    }
    if (/const supabaseKey = config\.supabase\.serviceRoleKey/.test(dbIndex)) {
      hits.push({ file: 'backend/db/index.js', pattern: 'shared supabaseKey prefers serviceRoleKey' });
    }
    const userScopedHelper = extractNamedFunction(dbIndex, 'createUserScopedSupabaseClient');
    if (!userScopedHelper) {
      hits.push({ file: 'backend/db/index.js', pattern: 'createUserScopedSupabaseClient missing' });
    } else {
      if (/serviceRoleKey|SUPABASE_SERVICE_ROLE_KEY/.test(userScopedHelper)) {
        hits.push({
          file: 'backend/db/index.js',
          pattern: 'createUserScopedSupabaseClient prefers or falls back to service role',
        });
      }
      if (/supabaseKey/.test(userScopedHelper) && /serviceRoleKey\s*\|\|\s*config\.supabase\.anonKey/.test(dbIndex)) {
        hits.push({
          file: 'backend/db/index.js',
          pattern: 'createUserScopedSupabaseClient uses shared service-role-preferring key',
        });
      }
      if (/if\s*\(\s*!userAccessToken\s*\)/.test(userScopedHelper) && /return supabase;/.test(userScopedHelper)) {
        hits.push({
          file: 'backend/db/index.js',
          pattern: 'missing token returns shared service-role client',
        });
      }
    }

    const supabaseServer = read('backend/lib/supabase-server.js');
    if (moduleScopeServiceRoleClient(supabaseServer)) {
      hits.push({
        file: 'backend/lib/supabase-server.js',
        pattern: 'default module-scope table client constructed with service role',
      });
    }

    const nextRoute = read('frontend/src/app/api/documents/route.ts');
    if (/createClient\s*\([\s\S]{0,200}SUPABASE_SERVICE_ROLE_KEY/.test(nextRoute)) {
      hits.push({
        file: 'frontend/src/app/api/documents/route.ts',
        pattern: 'Next documents route constructs service-role client',
      });
    }

    const duplicateDetection = read('backend/services/duplicateDetectionService.js');
    if (/createClient\s*\([\s\S]{0,120}(SUPABASE_SERVICE_ROLE_KEY|supabaseServiceKey)/.test(duplicateDetection)) {
      hits.push({
        file: 'backend/services/duplicateDetectionService.js',
        pattern: 'duplicateDetectionService constructs service-role client',
      });
    }

    ['backend/services/documentService.js', 'backend/routes/asbuilt.js'].forEach((relativePath) => {
      const source = read(relativePath);
      if (/createClient\s*\([\s\S]{0,200}(SUPABASE_SERVICE_ROLE_KEY|serviceRoleKey|supabaseServiceKey)/.test(source)) {
        hits.push({ file: relativePath, pattern: 'user-request file constructs service-role client' });
      }
    });

    const optionalClients = 'backend/lib/supabase-clients.js';
    if (fs.existsSync(path.join(ROOT, optionalClients))) {
      const source = read(optionalClients);
      const userScopedHelper = extractNamedFunction(source, 'createUserScopedSupabaseClient');
      if (userScopedHelper && /serviceRoleKey|SUPABASE_SERVICE_ROLE_KEY/.test(userScopedHelper)) {
        hits.push({
          file: optionalClients,
          pattern: 'createUserScopedSupabaseClient prefers or falls back to service role',
        });
      }
    }

    expect(hits).toEqual([]);
  });

  test('P3-T10 admin and operator scripts may retain service-role usage', () => {
    const allowed = [
      'backend/scripts/create-test-user.js',
      'scripts/import-users-to-supabase.js',
      'backend/scripts/clear-all-records.js',
    ];
    allowed.forEach((relativePath) => {
      expect(isAdminOrOperator(relativePath)).toBe(true);
      expect(fs.existsSync(path.join(ROOT, relativePath))).toBe(true);
    });
  });

  test('P3-T10 admin factory mentions of service role are allowed after the split', () => {
    const allowedFactoryFiles = [
      'backend/db/index.js',
      'backend/lib/supabase-server.js',
      'backend/lib/supabase-clients.js',
    ];
    allowedFactoryFiles.forEach((relativePath) => {
      const absolute = path.join(ROOT, relativePath);
      if (!fs.existsSync(absolute)) {
        return;
      }
      const source = fs.readFileSync(absolute, 'utf8');
      const mentionsServiceRole = /SUPABASE_SERVICE_ROLE_KEY|serviceRoleKey|supabaseServiceKey/.test(source);
      if (!mentionsServiceRole) {
        return;
      }
      expect(typeof source).toBe('string');
    });
  });
});
