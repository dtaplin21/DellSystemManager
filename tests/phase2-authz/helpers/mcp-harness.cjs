'use strict';

/**
 * Isolated MCP harness. Stubs the MCP SDK, winston, and PostgreSQL through an
 * ESM loader. Does not open a real database or network service.
 */

const path = require('path');
const {
  installSyntheticEnvironment,
  installNetworkGuard,
} = require('./isolation-guard');

async function main() {
  const callerAllowedEmails = process.env.MCP_ALLOWED_EMAILS;
  installSyntheticEnvironment(process.env.NODE_ENV || 'test');
  installNetworkGuard();
  process.env.MCP_MODE = 'internal';
  process.env.MCP_INTERNAL_AUTH = 'true';
  process.env.MCP_ALLOWED_EMAILS =
    callerAllowedEmails ||
    'internal-mcp@example.test,owner-a@example.test,owner-b@example.test,collaborator-c@example.test';

  const serverPath = path.resolve(__dirname, '../../../backend/mcp/server.js');
  await import(serverPath);
  await new Promise((resolve) => setTimeout(resolve, 50));

  const callToolHandler = global.__phase2McpCallToolHandler;
  if (typeof callToolHandler !== 'function') {
    throw new Error('MCP CallTool handler was not registered');
  }

  const emailOnly = await callToolHandler({
    params: {
      name: 'get_projects',
      arguments: {},
      _meta: { userEmail: 'internal-mcp@example.test' },
    },
  });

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

  const foreignPanels = await callToolHandler({
    params: {
      name: 'get_project_panels',
      arguments: { projectId: '11111111-1111-4111-8111-111111111111' },
      _meta: {
        userEmail: 'owner-b@example.test',
        userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        authorization: 'Bearer synthetic-owner-b-token',
      },
    },
  });

  const emptyOwnerProjects = await callToolHandler({
    params: {
      name: 'get_projects',
      arguments: {},
      _meta: {
        userEmail: 'collaborator-c@example.test',
        userId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        authorization: 'Bearer synthetic-collaborator-c-token',
      },
    },
  });

  const productionSynthetic = await callToolHandler({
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

  const ownerBProjects = await callToolHandler({
    params: {
      name: 'get_projects',
      arguments: {},
      _meta: {
        userEmail: 'owner-b@example.test',
        userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        authorization: 'Bearer synthetic-owner-b-token',
      },
    },
  });

  const pgStub = await import('./mcp-stubs/pg.mjs');
  process.stdout.write(
    JSON.stringify({
      emailOnly,
      ownerAProjects,
      foreignPanels,
      emptyOwnerProjects,
      productionSynthetic,
      ownerBProjects,
      allowedEmails: process.env.MCP_ALLOWED_EMAILS,
      nodeEnv: process.env.NODE_ENV,
      queries: pgStub.queries,
    })
  );
  process.exit(0);
}

main().catch((error) => {
  process.stderr.write(String(error && error.stack ? error.stack : error));
  process.exit(1);
});
