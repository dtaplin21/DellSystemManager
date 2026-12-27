'use strict';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.PGSSLMODE = 'disable';
process.env.SUPABASE_CONNECTION_MODE = 'auto';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://phase7-access.example.test';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'phase7-anon-key';
process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'phase7-anon-key';
process.env.JWT_SECRET = 'phase7-access-jwt-secret-not-for-production';
process.env.RATE_LIMIT_MAX = process.env.RATE_LIMIT_MAX || '600';
process.env.TRUST_PROXY = '1';

const fs = require('fs');
const http = require('http');
const path = require('path');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const { startDisposablePostgres } = require('./helpers/disposable-postgres');

const JWT_SECRET = process.env.JWT_SECRET;
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

function signUser(userId, email) {
  return jwt.sign({ sub: userId, email, role: 'authenticated' }, JWT_SECRET, { expiresIn: '2h' });
}

function request(port, method, urlPath, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
        },
      },
      res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed = text;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch (_error) {
            parsed = text;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

describe('Phase 7 exit tests against disposable Postgres', () => {
  let cluster;
  let pool;
  let server;
  let port;
  let ownerToken;
  const originalLog = console.log;
  const originalInfo = console.info;

  beforeAll(async () => {
    cluster = await startDisposablePostgres();
    process.env.DATABASE_URL = cluster.databaseUrl;

    pool = new Pool({ connectionString: cluster.databaseUrl, ssl: false });
    const schema = fs.readFileSync(path.join(__dirname, 'helpers/schema.sql'), 'utf8');
    await pool.query(schema);

    const dbExports = require('../../backend/db');
    dbExports.supabase.auth.getUser = async token => {
      try {
        const payload = jwt.verify(token, JWT_SECRET);
        return {
          data: {
            user: {
              id: payload.sub,
              email: payload.email,
              user_metadata: { subscription: 'premium' },
            },
          },
          error: null,
        };
      } catch (error) {
        return { data: { user: null }, error: { message: 'invalid token', status: 401 } };
      }
    };

    const express = require('express');
    const { attachRateLimitIdentity } = require('../../backend/middlewares/rateLimitIdentity');
    const { generalLimiter } = require('../../backend/middlewares/rateLimiter');
    const panelLayoutRoutes = require('../../backend/routes/panelLayout');
    const aiAutomationRoutes = require('../../backend/routes/ai-automation');

    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    app.use('/api', attachRateLimitIdentity);
    app.use('/api', generalLimiter);
    app.use('/api/panel-layout', panelLayoutRoutes);
    app.use('/api/ai-automation', aiAutomationRoutes);

    await new Promise(resolve => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    port = server.address().port;
    ownerToken = signUser(OWNER_ID, 'owner@example.test');
  });

  afterAll(async () => {
    console.log = originalLog;
    console.info = originalInfo;
    if (server) {
      await new Promise(resolve => {
        server.close(resolve);
      });
    }
    try {
      const dbExports = require('../../backend/db');
      if (dbExports.pool) {
        await dbExports.pool.end();
      }
    } catch (_error) {
      // Pool may already be closed.
    }
    if (pool) {
      await pool.end();
    }
    if (cluster) {
      await cluster.stop();
    }
  });

  test('duplicate panel_layouts rows merge and project_id becomes unique', async () => {
    const userId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const projectId = '22222222-2222-4222-8222-222222222222';
    await pool.query(
      `INSERT INTO users (id, email, display_name, subscription) VALUES ($1, $2, $3, 'basic')`,
      [userId, 'dup@example.test', 'Dup Owner']
    );
    await pool.query(`INSERT INTO projects (id, user_id, name) VALUES ($1, $2, $3)`, [
      projectId,
      userId,
      'Duplicate Layout Project',
    ]);
    await pool.query(
      `INSERT INTO panel_layouts (id, project_id, panels, last_updated)
       VALUES
         ($1, $3, $4::jsonb, NOW() - INTERVAL '1 hour'),
         ($2, $3, $5::jsonb, NOW())`,
      [
        '33333333-3333-4333-8333-333333333333',
        '44444444-4444-4444-8444-444444444444',
        projectId,
        JSON.stringify([{ id: 'panel-old', x: 1, y: 1 }]),
        JSON.stringify([{ id: 'panel-new', x: 2, y: 2 }]),
      ]
    );

    const migration = fs.readFileSync(
      path.join(__dirname, '../../backend/db/migrations/015_unique_panel_layouts_project_id.sql'),
      'utf8'
    );
    await pool.query(migration);

    const rows = await pool.query('SELECT panels FROM panel_layouts WHERE project_id = $1', [
      projectId,
    ]);
    expect(rows.rowCount).toBe(1);
    const ids = rows.rows[0].panels.map(panel => panel.id).sort();
    expect(ids).toEqual(['panel-new', 'panel-old']);

    await expect(
      pool.query(`INSERT INTO panel_layouts (project_id, panels) VALUES ($1, '[]'::jsonb)`, [
        projectId,
      ])
    ).rejects.toThrow(/unique|duplicate/i);
  });

  test('50 simultaneous moves save 50 of 50', async () => {
    console.log = () => {};
    console.info = () => {};

    await pool.query(
      `INSERT INTO users (id, email, display_name, subscription) VALUES ($1, $2, $3, 'basic')`,
      [OWNER_ID, 'owner@example.test', 'Owner']
    );
    await pool.query(`INSERT INTO projects (id, user_id, name) VALUES ($1, $2, $3)`, [
      PROJECT_ID,
      OWNER_ID,
      'Concurrent Move Project',
    ]);

    const panels = Array.from({ length: 50 }, (_, index) => ({
      id: `panel-${index}`,
      x: index,
      y: index,
      width: 10,
      height: 10,
      rotation: 0,
    }));
    await pool.query(`INSERT INTO panel_layouts (project_id, panels) VALUES ($1, $2::jsonb)`, [
      PROJECT_ID,
      JSON.stringify(panels),
    ]);

    const responses = await Promise.all(
      panels.map((panel, index) =>
        request(port, 'POST', '/api/panel-layout/move-panel', {
          token: ownerToken,
          body: {
            projectId: PROJECT_ID,
            panelId: panel.id,
            newPosition: { x: 1000 + index, y: 2000 + index },
          },
        })
      )
    );

    const successes = responses.filter(
      response => response.status === 200 && response.body && response.body.success
    );
    expect(successes).toHaveLength(50);

    const saved = await pool.query('SELECT panels FROM panel_layouts WHERE project_id = $1', [
      PROJECT_ID,
    ]);
    const savedPanels = saved.rows[0].panels;
    expect(savedPanels).toHaveLength(50);
    for (let index = 0; index < 50; index += 1) {
      const panel = savedPanels.find(entry => entry.id === `panel-${index}`);
      expect(panel).toBeTruthy();
      expect(panel.x).toBe(1000 + index);
      expect(panel.y).toBe(2000 + index);
    }
  });

  test('10 simultaneous first writes create one layout with 10 panels', async () => {
    console.log = () => {};
    console.info = () => {};

    const userId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const projectId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    await pool.query(
      `INSERT INTO users (id, email, display_name, subscription) VALUES ($1, $2, $3, 'basic')`,
      [userId, 'first-write@example.test', 'First Write Owner']
    );
    await pool.query(`INSERT INTO projects (id, user_id, name) VALUES ($1, $2, $3)`, [
      projectId,
      userId,
      'First Write Project',
    ]);

    const token = signUser(userId, 'first-write@example.test');
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        request(port, 'POST', '/api/panel-layout/create-panel', {
          token,
          body: {
            projectId,
            panelData: {
              panelNumber: `FW-${index + 1}`,
              x: index,
              y: index,
              width: 10,
              height: 10,
            },
          },
        })
      )
    );

    expect(responses.map(response => response.status)).toEqual(Array(10).fill(200));

    const layouts = await pool.query('SELECT panels FROM panel_layouts WHERE project_id = $1', [
      projectId,
    ]);
    expect(layouts.rowCount).toBe(1);
    expect(layouts.rows[0].panels).toHaveLength(10);
  });

  test('40 users making 100 moves each are never rate limited', async () => {
    console.log = () => {};
    console.info = () => {};

    const users = [];
    for (let userIndex = 0; userIndex < 40; userIndex += 1) {
      const suffix = String(userIndex).padStart(12, '0');
      const userId = `cccccccc-cccc-4ccc-8ccc-${suffix}`;
      const projectId = `dddddddd-dddd-4ddd-8ddd-${suffix}`;
      const email = `user-${userIndex}@example.test`;
      await pool.query(
        `INSERT INTO users (id, email, display_name, subscription) VALUES ($1, $2, $3, 'basic')`,
        [userId, email, `User ${userIndex}`]
      );
      await pool.query(`INSERT INTO projects (id, user_id, name) VALUES ($1, $2, $3)`, [
        projectId,
        userId,
        `Project ${userIndex}`,
      ]);
      await pool.query(`INSERT INTO panel_layouts (project_id, panels) VALUES ($1, $2::jsonb)`, [
        projectId,
        JSON.stringify([{ id: `move-panel-${userIndex}`, x: 0, y: 0, width: 10, height: 10 }]),
      ]);
      users.push({
        userId,
        projectId,
        token: signUser(userId, email),
        panelId: `move-panel-${userIndex}`,
      });
    }

    const started = Date.now();
    const workerResults = await Promise.all(
      users.map(async user => {
        const statuses = [];
        for (let move = 0; move < 100; move += 1) {
          const response = await request(port, 'POST', '/api/panel-layout/move-panel', {
            token: user.token,
            body: {
              projectId: user.projectId,
              panelId: user.panelId,
              newPosition: { x: move, y: move },
            },
          });
          statuses.push(response.status);
        }
        return statuses;
      })
    );
    const elapsedMs = Date.now() - started;
    expect(elapsedMs).toBeLessThan(10 * 60 * 1000);

    const allStatuses = workerResults.flat();
    expect(allStatuses).toHaveLength(4000);
    expect(allStatuses.filter(status => status === 429)).toEqual([]);
    expect(allStatuses.every(status => status === 200)).toBe(true);
  });

  test('basic users cannot run layout automation and metadata cannot raise the tier', async () => {
    const response = await request(
      port,
      'POST',
      `/api/ai-automation/${PROJECT_ID}/optimize-panels`,
      {
        token: ownerToken,
        body: { optimizationSettings: { mode: 'material' } },
      }
    );
    expect(response.status).toBe(403);
    expect(response.body.requiredTier).toBe('premium');

    const stored = await pool.query('SELECT subscription FROM users WHERE id = $1', [OWNER_ID]);
    expect(stored.rows[0].subscription).toBe('basic');
  });
});
