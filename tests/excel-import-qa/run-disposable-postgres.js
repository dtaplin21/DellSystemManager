'use strict';

/**
 * Apply repository migrations, including 016, on a disposable local Postgres
 * cluster created for this QA task. Never connects to port 5432 or to any
 * DATABASE_URL from the environment.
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

function run(bin, args, options = {}) {
  const result = spawnSync(bin, args, { encoding: 'utf8', ...options });
  if (result.status !== 0) {
    const error = new Error(
      `${path.basename(bin)} ${args.join(' ')} failed: ${result.stderr || result.stdout || result.error}`
    );
    error.result = result;
    throw error;
  }
  return result;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && address.port;
      server.close(error => (error ? reject(error) : resolve(port)));
    });
    server.on('error', reject);
  });
}

async function withClient(databaseUrl, fn) {
  const client = new Client({ connectionString: databaseUrl, ssl: false });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function main() {
  if (!fs.existsSync(path.join(PG_BIN, 'initdb')) || !fs.existsSync(path.join(PG_BIN, 'psql'))) {
    throw new Error('Postgres.app binaries were not found for a disposable cluster');
  }

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'excel-qa-pg-'));
  const port = await getFreePort();
  if (port === 5432 || port === 5433 || port === 6543) {
    throw new Error(`Refusing disposable cluster on reserved port ${port}`);
  }

  const report = {
    port,
    dataDir,
    migrations: [],
    rerun016: null,
    checks: {},
  };

  const pgCtl = path.join(PG_BIN, 'pg_ctl');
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

    const databaseUrl = `postgresql://excelqa@127.0.0.1:${port}/excelqa`;
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter(name => name.endsWith('.sql'))
      .sort();

    await withClient(databaseUrl, async client => {
      await client.query('CREATE ROLE anon NOLOGIN');
      await client.query('CREATE ROLE authenticated NOLOGIN');
      await client.query('CREATE ROLE excel_qa_reader NOLOGIN');
    });

    for (const filename of files) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8');
      try {
        await withClient(databaseUrl, async client => {
          await client.query(sql);
        });
        report.migrations.push({ filename, status: 'PASSED' });
      } catch (error) {
        report.migrations.push({ filename, status: 'FAILED', error: error.message });
        break;
      }
    }

    const migration016 = report.migrations.find(
      item => item.filename === '016_add_excel_import.sql'
    );
    if (migration016 && migration016.status === 'PASSED') {
      try {
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, '016_add_excel_import.sql'), 'utf8');
        await withClient(databaseUrl, async client => {
          await client.query(sql);
        });
        report.rerun016 = { status: 'PASSED' };
      } catch (error) {
        report.rerun016 = { status: 'FAILED', error: error.message };
      }
    } else {
      report.rerun016 = { status: 'NOT EXECUTED', reason: '016 did not apply on the first pass' };
    }

    await withClient(databaseUrl, async client => {
      const tables = await client.query(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN ('asbuilt_records', 'qc_data', 'excel_imports', 'excel_column_knowledge')
        ORDER BY table_name
      `);
      report.checks.tables = tables.rows.map(row => row.table_name);

      const extensions = await client.query(`SELECT extname FROM pg_extension ORDER BY extname`);
      report.checks.extensions = extensions.rows.map(row => row.extname);
      report.checks.hasVectorExtension = report.checks.extensions.includes('vector');

      const embedding = await client.query(`
        SELECT data_type, udt_name
        FROM information_schema.columns
        WHERE table_name = 'excel_column_knowledge' AND column_name = 'embedding'
      `);
      report.checks.embeddingColumn = embedding.rows[0] || null;

      const rls = await client.query(`
        SELECT relname, relrowsecurity, relforcerowsecurity
        FROM pg_class
        WHERE relname IN ('excel_imports', 'excel_column_knowledge')
        ORDER BY relname
      `);
      report.checks.rls = rls.rows;

      const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const projectId = '11111111-1111-4111-8111-111111111111';
      await client.query(
        `INSERT INTO users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
        [userId, 'excel-qa@example.test']
      );
      await client.query(
        `INSERT INTO projects (id, user_id, name) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
        [projectId, userId, 'Excel QA']
      );
      const inserted = await client.query(
        `INSERT INTO excel_imports (project_id, user_id, file_name, tables)
         VALUES ($1, $2, 'qa.xlsx', '[]'::jsonb)
         RETURNING id`,
        [projectId, userId]
      );
      report.checks.ownerInsertId = inserted.rows[0].id;

      const ownerSelect = await client.query('SELECT count(*)::int AS n FROM excel_imports');
      report.checks.ownerSelectCount = ownerSelect.rows[0].n;

      await client.query('GRANT SELECT ON excel_imports TO excel_qa_reader');
      await client.query('SET ROLE excel_qa_reader');
      const readerSelect = await client.query('SELECT count(*)::int AS n FROM excel_imports');
      report.checks.readerSelectCount = readerSelect.rows[0].n;
      await client.query('RESET ROLE');

      let anonError = null;
      try {
        await client.query('SET ROLE anon');
        await client.query('SELECT count(*) FROM excel_imports');
      } catch (error) {
        anonError = error.message;
      } finally {
        await client.query('RESET ROLE');
      }
      report.checks.anonSelectError = anonError;

      const vector = Array.from({ length: 1536 }, (_, i) => (i === 0 ? 0.25 : 0));
      await client.query(
        `INSERT INTO excel_column_knowledge (form_type, field, content, embedding)
         VALUES ('panel_placement', 'panelNumber', 'Panel Number (Panel Placement)', $1::real[])`,
        [vector]
      );
      await client.query(
        `INSERT INTO excel_column_knowledge (form_type, field, content)
         VALUES ('panel_placement', 'panelNumber', 'Panel Number (Panel Placement)')
         ON CONFLICT DO NOTHING`
      );
      const knowledge = await client.query(
        `SELECT cardinality(embedding) AS dims FROM excel_column_knowledge WHERE embedding IS NOT NULL`
      );
      report.checks.embeddingDims = knowledge.rows.map(row => row.dims);

      let badDims = null;
      try {
        await client.query(
          `INSERT INTO excel_column_knowledge (form_type, field, content, embedding)
           VALUES ('panel_placement', 'rollNumber', 'Roll', $1::real[])`,
          [[1, 2, 3]]
        );
      } catch (error) {
        badDims = error.message;
      }
      report.checks.badEmbeddingRejected = badDims;

      await client.query(
        `INSERT INTO asbuilt_records (project_id, panel_id, domain, raw_data, mapped_data)
         VALUES ($1, $2, 'panel_seaming', '{}'::jsonb, '{}'::jsonb),
                ($1, $2, 'panel_seaming', '{}'::jsonb, '{}'::jsonb)`,
        [projectId, '55555555-5555-4555-8555-555555555555']
      );
      const asbuiltCount = await client.query(
        `SELECT count(*)::int AS n FROM asbuilt_records WHERE project_id = $1`,
        [projectId]
      );
      report.checks.duplicateNullSourceDocInserts = asbuiltCount.rows[0].n;

      await client.query(
        `INSERT INTO excel_column_knowledge (form_type, field, content)
         VALUES ('panel_placement', 'panelNumber', 'Panel Number (Panel Placement). Also written: panel #')
         ON CONFLICT DO NOTHING`
      );
      await client.query(
        `INSERT INTO excel_column_knowledge (form_type, field, content)
         VALUES ('panel_placement', 'panelNumber', 'Panel Number (Panel Placement). Also written: panel #')
         ON CONFLICT DO NOTHING`
      );
      const conflictCount = await client.query(
        `SELECT count(*)::int AS n FROM excel_column_knowledge
         WHERE user_id IS NULL AND form_type = 'panel_placement' AND field = 'panelNumber'
           AND content = 'Panel Number (Panel Placement). Also written: panel #'`
      );
      report.checks.knowledgeRowsAfterConflictDoNothing = conflictCount.rows[0].n;

      const pending = await client.query(
        `SELECT id FROM excel_column_knowledge
         WHERE embedding IS NULL AND user_id IS NULL AND field = 'panelNumber'
           AND content = 'Panel Number (Panel Placement). Also written: panel #'`
      );
      const retrieveVector = Array.from({ length: 1536 }, (_, i) => (i === 1 ? 0.5 : 0));
      await client.query(
        `UPDATE excel_column_knowledge SET embedding = $1::real[] WHERE id = $2 AND embedding IS NULL`,
        [retrieveVector, pending.rows[0].id]
      );
      const ranked = await client.query(
        `SELECT form_type, field, content, user_id IS NOT NULL AS learned, embedding
         FROM excel_column_knowledge
         WHERE embedding IS NOT NULL AND (user_id = $1 OR user_id IS NULL)`,
        [userId]
      );
      report.checks.retrieveCandidateCount = ranked.rows.length;
      report.checks.retrieveEmbeddingIsArray = Array.isArray(
        ranked.rows[0] && ranked.rows[0].embedding
      );
      report.checks.retrieveEmbeddingDims =
        ranked.rows[0] && ranked.rows[0].embedding ? ranked.rows[0].embedding.length : null;
    });
  } finally {
    spawnSync(pgCtl, ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8' });
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  const failed =
    report.migrations.some(item => item.status === 'FAILED') ||
    (report.rerun016 && report.rerun016.status === 'FAILED');
  process.exit(failed ? 1 : 0);
}

main().catch(error => {
  console.error(error.stack || error.message);
  process.exit(1);
});
