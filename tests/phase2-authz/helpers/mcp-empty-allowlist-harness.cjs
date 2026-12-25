'use strict';

/**
 * Isolated MCP harness for empty or unset MCP_ALLOWED_EMAILS.
 * Does not print allowlist values.
 */

const path = require('path');
const {
  installSyntheticEnvironment,
  installNetworkGuard,
} = require('./isolation-guard');

function jsonResponse(payload, ok = true) {
  return {
    ok,
    status: ok ? 200 : 401,
    async json() {
      return payload;
    },
  };
}

async function main() {
  const mode = process.env.PHASE2_MCP_ALLOWLIST_MODE === 'unset' ? 'unset' : 'empty';
  installSyntheticEnvironment(process.env.NODE_ENV || 'test');
  installNetworkGuard();
  process.env.PHASE2_AUTHZ_ISOLATED = '1';
  process.env.MCP_MODE = 'internal';
  process.env.MCP_INTERNAL_AUTH = 'true';

  if (mode === 'unset') {
    delete process.env.MCP_ALLOWED_EMAILS;
  } else {
    process.env.MCP_ALLOWED_EMAILS = '';
  }

  const wrapperPath = path.resolve(__dirname, '../../../backend/mcp/config-wrapper.cjs');
  delete require.cache[require.resolve(wrapperPath)];
  const wrapper = require(wrapperPath);
  const fallbackEmails = Array.isArray(wrapper.auth.internal.allowedEmails)
    ? wrapper.auth.internal.allowedEmails.map((email) => String(email).trim().toLowerCase()).filter(Boolean)
    : [];
  const fallbackEmail = fallbackEmails[0] || '';

  const originalFetch = global.fetch;
  global.fetch = async (url, options = {}) => {
    const href = String(url);
    if (href.includes('/auth/v1/user')) {
      const headers = options.headers || {};
      const authorization = String(headers.Authorization || headers.authorization || '');
      if (authorization.includes('synthetic-config-fallback-token') && fallbackEmail) {
        return jsonResponse({
          id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          email: fallbackEmail,
        });
      }
      if (authorization.includes('synthetic-owner-a-token')) {
        return jsonResponse({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          email: 'owner-a@example.test',
        });
      }
      return jsonResponse({ error: 'invalid token' }, false);
    }
    if (typeof originalFetch === 'function') {
      return originalFetch(url, options);
    }
    throw new Error('PHASE2_AUTHZ_ISOLATION: unexpected fetch');
  };

  const serverPath = path.resolve(__dirname, '../../../backend/mcp/server.js');
  await import(serverPath);
  await new Promise((resolve) => setTimeout(resolve, 50));

  const callToolHandler = global.__phase2McpCallToolHandler;
  if (typeof callToolHandler !== 'function') {
    throw new Error('MCP CallTool handler was not registered');
  }

  const ownerAProjects = await callToolHandler({
    params: {
      name: 'get_projects',
      arguments: {},
      _meta: {
        userEmail: 'owner-a@example.test',
        userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        authorization: 'Bearer synthetic-owner-a-token',
      },
    },
  });

  const fallbackIdentityProjects = await callToolHandler({
    params: {
      name: 'get_projects',
      arguments: {},
      _meta: {
        authorization: 'Bearer synthetic-config-fallback-token',
      },
    },
  });

  process.stdout.write(
    JSON.stringify({
      mode,
      allowlistConfigured: Boolean(
        typeof process.env.MCP_ALLOWED_EMAILS === 'string' && process.env.MCP_ALLOWED_EMAILS.trim()
      ),
      ownerAProjects,
      fallbackIdentityProjects,
    })
  );
  process.exit(0);
}

main().catch((error) => {
  process.stderr.write(String(error && error.stack ? error.stack : error));
  process.exit(1);
});
