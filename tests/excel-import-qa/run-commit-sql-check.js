'use strict';

/**
 * Execute the Excel import commit SQL against a disposable local Postgres.
 * Does not use DATABASE_URL or port 5432.
 */

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { Client } = require('pg');

const ROOT = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(ROOT, 'backend/db/migrations');
const PG_BIN = '/Volumes/Postgres-3.0-19/Postgres.app/Contents/Versions/19/bin';

function run(bin, args) {
  const result = spawnSync(bin, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${path.basename(bin)} failed: ${result.stderr || result.stdout}`);
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => (error ? reject(error) : resolve(port)));
    });
    server.on('error', reject);
  });
}

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'excel-qa-sql-'));
  const port = await getFreePort();
  if ([5432, 5433, 6543].includes(port)) {
    throw new Error(`Refusing reserved port ${port}`);
  }
  const pgCtl = path.join(PG_BIN, 'pg_ctl');
  const report = { port, checks: {} };

  try {
    run(path.join(PG_BIN, 'initdb'), [
      '-D',
      dataDir,
      '-U',
      'excelqa',
      '--auth=trust',
      '--no-instructions',
    ]);
    run(pgCtl, [
      '-D',
      dataDir,
      '-l',
      path.join(dataDir, 'postgres.log'),
      '-o',
      `-p ${port} -k ${dataDir} -c listen_addresses=127.0.0.1`,
      '-w',
      'start',
    ]);
    run(path.join(PG_BIN, 'createdb'), [
      '-h',
      '127.0.0.1',
      '-p',
      String(port),
      '-U',
      'excelqa',
      'excelqa',
    ]);

    const client = new Client({
      connectionString: `postgresql://excelqa@127.0.0.1:${port}/excelqa`,
      ssl: false,
    });
    await client.connect();
    try {
      const files = fs
        .readdirSync(MIGRATIONS_DIR)
        .filter(name => name.endsWith('.sql'))
        .sort();
      for (const filename of files) {
        await client.query(fs.readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8'));
      }

      const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const otherUser = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const projectId = '11111111-1111-4111-8111-111111111111';
      const importId = '33333333-3333-4333-8333-333333333333';
      const panelId = '55555555-5555-4555-8555-555555555555';
      const formId = '66666666-6666-4666-8666-666666666666';

      await client.query(`INSERT INTO users (id, email) VALUES ($1, $2), ($3, $4)`, [
        userId,
        'a@example.test',
        otherUser,
        'b@example.test',
      ]);
      await client.query(`INSERT INTO projects (id, user_id, name) VALUES ($1, $2, $3)`, [
        projectId,
        userId,
        'Excel QA',
      ]);
      await client.query(
        `INSERT INTO excel_imports (id, project_id, user_id, file_name, tables)
         VALUES ($1, $2, $3, 'qa.xlsx', $4::jsonb)`,
        [
          importId,
          projectId,
          userId,
          JSON.stringify([{ id: 't0', headers: ['Panel #'], rows: [] }]),
        ]
      );

      const scoped = await client.query(
        `SELECT id FROM excel_imports WHERE id = $1 AND project_id = $2 AND user_id = $3`,
        [importId, projectId, userId]
      );
      const foreign = await client.query(
        `SELECT id FROM excel_imports WHERE id = $1 AND project_id = $2 AND user_id = $3`,
        [importId, projectId, otherUser]
      );
      report.checks.ownerScopedSelect = scoped.rowCount;
      report.checks.foreignUserSelect = foreign.rowCount;

      const records = [
        {
          id: formId,
          panel_id: panelId,
          domain: 'panel_placement',
          raw_data: { 'Panel #': 'P-1', _rowKey: 'abc' },
          mapped_data: { panelNumber: 'P-1', dateTime: '2026-03-04' },
          ai_confidence: 0.91,
          requires_review: false,
          location_description: 'Cell 1',
          placement_type: null,
          location_distance: null,
          location_direction: null,
        },
      ];

      await client.query(
        `INSERT INTO asbuilt_records (id, project_id, panel_id, domain, raw_data, mapped_data, ai_confidence, requires_review,
          created_by, source, status, location_description, placement_type, location_distance, location_direction)
         SELECT r.id, $1::uuid, r.panel_id, r.domain::asbuilt_domain, r.raw_data, r.mapped_data, r.ai_confidence,
           r.requires_review, $2::uuid, 'import', 'pending', r.location_description, r.placement_type,
           r.location_distance, r.location_direction
         FROM jsonb_to_recordset($3::jsonb) AS r(id uuid, panel_id uuid, domain text, raw_data jsonb,
           mapped_data jsonb, ai_confidence numeric, requires_review boolean, location_description text, placement_type text,
           location_distance numeric, location_direction text)`,
        [projectId, userId, JSON.stringify(records)]
      );

      const stored = await client.query(
        `SELECT source, status, domain, mapped_data->>'panelNumber' AS panel, raw_data->>'_rowKey' AS row_key
         FROM asbuilt_records WHERE id = $1`,
        [formId]
      );
      report.checks.insertedForm = stored.rows[0];

      const learned = [
        {
          form_type: 'panel_placement',
          field: 'panelNumber',
          content: 'Panel # (Panel Placement)',
        },
      ];
      await client.query(
        `INSERT INTO excel_column_knowledge (user_id, form_type, field, content)
         SELECT $1::uuid, l.form_type, l.field, l.content
         FROM jsonb_to_recordset($2::jsonb) AS l(form_type text, field text, content text)
         ON CONFLICT DO NOTHING`,
        [userId, JSON.stringify(learned)]
      );
      await client.query(
        `INSERT INTO excel_column_knowledge (user_id, form_type, field, content)
         SELECT $1::uuid, l.form_type, l.field, l.content
         FROM jsonb_to_recordset($2::jsonb) AS l(form_type text, field text, content text)
         ON CONFLICT DO NOTHING`,
        [userId, JSON.stringify(learned)]
      );
      const knowledgeCount = await client.query(
        `SELECT count(*)::int AS n FROM excel_column_knowledge WHERE user_id = $1`,
        [userId]
      );
      report.checks.learnedRowsAfterDuplicateInsert = knowledgeCount.rows[0].n;

      const result = { formsCreated: 1, panelsCreated: 1, needReview: 0, skipped: 0 };
      await client.query(
        `UPDATE excel_imports SET status = 'imported', imported_at = NOW(), result = $1::jsonb WHERE id = $2`,
        [JSON.stringify(result), importId]
      );
      const imported = await client.query(
        `SELECT status, result FROM excel_imports WHERE id = $1`,
        [importId]
      );
      report.checks.importedRow = imported.rows[0];
    } finally {
      await client.end();
    }
  } finally {
    spawnSync(pgCtl, ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8' });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main().catch(error => {
  console.error(error.stack || error.message);
  process.exit(1);
});
