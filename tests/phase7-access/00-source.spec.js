'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

describe('Phase 7 source contracts', () => {
  test('layout writes use a transaction helper with a row lock', () => {
    const lock = read('backend/services/layoutLock.js');
    expect(lock).toMatch(/for\('update'\)/);
    expect(lock).toMatch(/db\.transaction/);
    expect(read('backend/services/panelLayoutService.js')).toMatch(/_withLockedLayout/);
    expect(read('backend/routes/qc-data.js')).toMatch(/applyRowLock/);
    expect(read('backend/routes/ai-automation.js')).toMatch(/withLockedLayout/);
    expect(read('backend/services/complianceOperationsService.js')).toMatch(/withLockedLayout/);
    expect(read('backend/services/project-context-store.js')).toMatch(/withLockedLayout/);
  });

  test('duplicate layouts are merged before a unique project_id constraint', () => {
    const migration = read('backend/db/migrations/015_unique_panel_layouts_project_id.sql');
    expect(migration).toMatch(/HAVING COUNT\(\*\) > 1/);
    expect(migration).toMatch(/panel_layouts_project_id_key UNIQUE \(project_id\)/);
    expect(read('backend/db/schema.js')).toMatch(/projectId: uuid\('project_id'\)\.notNull\(\)\.unique\(\)/);
  });

  test('chat payload keeps the login token out of AI context', () => {
    const source = read('backend/routes/ai.js');
    expect(source).toMatch(/tool_auth: authToken/);
    expect(source).toMatch(/delete safeContext\.auth_token/);
    expect(source).not.toMatch(/context:\s*\{[\s\S]*auth_token:\s*authToken/);
    expect(read('ai_service/hybrid_ai_architecture.py')).toMatch(/strip_auth_secrets/);
    expect(read('ai_service/app.py')).toMatch(/tool_auth=tool_auth/);
  });

  test('new users default to basic and only Stripe webhooks write the tier', () => {
    expect(read('backend/middlewares/auth.js')).toMatch(/'basic'/);
    expect(read('backend/middlewares/auth.js')).not.toMatch(/user_metadata\?\.subscription/);
    const payments = read('backend/routes/payments.js');
    const patchStart = payments.indexOf("router.patch('/subscription'");
    const deleteStart = payments.indexOf("router.delete('/subscription'");
    const webhookStart = payments.indexOf("router.post('/webhook'");
    const patchBody = payments.slice(patchStart, deleteStart);
    expect(patchBody).not.toMatch(/\.set\(\{\s*subscription:/);
    expect(payments.slice(webhookStart)).toMatch(/subscription: session\.metadata\.planId/);
    expect(payments.slice(webhookStart)).toMatch(/\.set\(\{ subscription: planId \}\)/);
  });

  test('layout automation routes enforce premium', () => {
    expect(read('backend/routes/ai.js')).toMatch(/automate-layout[\s\S]*subscriptionCheck\('premium'\)/);
    expect(read('backend/routes/panelLayout.js')).toMatch(/\/optimize[\s\S]*subscriptionCheck\('premium'\)/);
    expect(read('backend/routes/ai-automation.js')).toMatch(/optimize-panels[\s\S]*subscriptionCheck\('premium'\)/);
    expect(read('backend/routes/panels.js')).toMatch(/populate-from-analysis[\s\S]*subscriptionCheck\('premium'\)/);
    expect(read('backend/routes/panelLayout.js')).toMatch(
      /router\.post\('\/move-panel', auth, requireProjectAccess,/
    );
  });

  test('trust proxy is set and signed-in limits key by user ID', () => {
    const server = read('backend/server.js');
    expect(server).toMatch(/app\.set\('trust proxy'/);
    expect(server).toMatch(/attachRateLimitIdentity/);
    expect(read('backend/middlewares/rateLimiter.js')).toMatch(/keyGenerator: rateLimitKey/);
    expect(read('backend/middlewares/rateLimitIdentity.js')).toMatch(/user:\$\{userId\}/);
  });
});
