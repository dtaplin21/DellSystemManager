'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '../..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

describe('Excel import source contracts', () => {
  test('migration 016 exists, is idempotent, and does not require pgvector', () => {
    const sql = read('backend/db/migrations/016_add_excel_import.sql');
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS excel_column_knowledge/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS excel_imports/);
    expect(sql).toMatch(/embedding real\[\]/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).not.toMatch(/CREATE EXTENSION(?: IF NOT EXISTS)? vector/i);
    expect(sql).not.toMatch(/\bvector\s*\(/i);
    expect(sql).not.toMatch(/DROP TABLE/i);
    expect(sql).not.toMatch(/asbuilt_records/i);
    expect(sql).not.toMatch(/qc_data/i);
  });

  test('existing as-built import and QC import routes remain registered', () => {
    const server = read('backend/server.js');
    expect(server).toMatch(/app\.use\('\/api\/asbuilt'/);
    expect(server).toMatch(/app\.use\('\/api\/qc-data'/);
    expect(server).toMatch(/app\.use\('\/api\/excel-import'/);

    const asbuilt = read('backend/routes/asbuilt.js');
    expect(asbuilt).toMatch(/router\.post\('\/import'/);

    const qc = read('backend/routes/qc-data.js');
    expect(qc).toMatch(/router\.post\('\/:projectId\/import'/);
  });

  test('existing Excel helpers and QC/as-built import UIs were not rewritten', () => {
    const unchanged = [
      'backend/routes/asbuilt.js',
      'backend/routes/qc-data.js',
      'backend/services/spreadsheet.js',
      'backend/services/asbuiltImportAI.js',
      'frontend/src/lib/excel-import.ts',
      'frontend/src/components/panel-layout/excel-import-modal.tsx',
      'frontend/src/components/qc-data/excel-importer.tsx',
    ];
    const diff = execSync(`git diff --name-only HEAD -- ${unchanged.join(' ')}`, {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    expect(diff).toBe('');
    for (const rel of unchanged) {
      expect(fs.existsSync(path.join(root, rel))).toBe(true);
    }
  });

  test('excel import route enforces auth, project access, and premium panel creation', () => {
    const route = read('backend/routes/excelImport.js');
    expect(route).toMatch(
      /router\.post\('\/:projectId', auth, requireProjectAccess, uploadLimiter, readFile/
    );
    expect(route).toMatch(
      /router\.post\('\/:projectId\/:importId\/preview', auth, requireProjectAccess/
    );
    expect(route).toMatch(
      /router\.post\('\/:projectId\/:importId\/commit', auth, requireProjectAccess/
    );
    expect(route).toMatch(/req\.user\.isAdmin === true \|\| req\.user\.subscription === 'premium'/);
    expect(route).toMatch(/limits: \{ fileSize: 10 \* 1024 \* 1024/);
    expect(route).toMatch(/\\\.\(xlsx\|xlsm\)\$/);
  });

  test('preview and commit queries scope excel_imports by id, project_id, and user_id', () => {
    const service = read('backend/services/excelFormImport.js');
    expect(service).toMatch(
      /SELECT \* FROM excel_imports WHERE id = \$1 AND project_id = \$2 AND user_id = \$3/
    );
    expect(service).toMatch(
      /SELECT \* FROM excel_imports WHERE id = \$\{importId\} AND project_id = \$\{projectId\} AND user_id = \$\{userId\} FOR UPDATE/
    );
    expect(service).toMatch(
      /if \(row\.status === 'imported'\) return parseJson\(row\.result, row\.result\)/
    );
    expect(service).toMatch(/error\.response\?\.status === 422/);
    expect(service).toMatch(/throw fail\(502,/);
  });

  test('frontend Excel Import page accepts xlsx/xlsm and links to imported forms', () => {
    const pagePath = 'frontend/src/app/dashboard/excel-import/page.tsx';
    expect(fs.existsSync(path.join(root, pagePath))).toBe(true);
    const page = read(pagePath);
    expect(page).toMatch(/accept="\.xlsx,\.xlsm"/);
    expect(page).toMatch(/\/dashboard\/forms\?projectId=\$\{projectId\}&source=import/);
    const sidebar = read('frontend/src/components/layout/sidebar.tsx');
    expect(sidebar).toMatch(/href: '\/dashboard\/excel-import'/);
  });

  test('forms page defaults to source=mobile when the query is absent', () => {
    const forms = read('frontend/src/app/dashboard/forms/page.tsx');
    expect(forms).toMatch(/searchParams\.get\('source'\) === 'import' \? 'import' : 'mobile'/);
    expect(forms).toMatch(/source=\$\{source\}/);
  });

  test('Flask excel analyze maps workbook errors to 422', () => {
    const app = read('ai_service/app.py');
    expect(app).toMatch(/@app\.route\('\/api\/ai\/excel\/analyze', methods=\['POST'\]\)/);
    expect(app).toMatch(
      /except ExcelError as error:\n {8}return jsonify\(\{'error': str\(error\)\}\), 422/
    );
  });

  test('AI service start gate requires psycopg2 before skipping requirements install', () => {
    const starter = read('scripts/start-ai-service.js');
    expect(starter).toMatch(/import flask, openai, pydantic, crewai, langchain, psycopg2/);
    expect(starter).toMatch(/install -q -r requirements\.txt/);
    const requirements = read('ai_service/requirements.txt');
    expect(requirements).toMatch(/psycopg2-binary/);
  });

  test('AI service deploy contract declares operator-supplied Postgres URLs', () => {
    const render = read('render.yaml');
    const aiBlock = render.split('# AI Service (Python/Flask)')[1].split('# Worker Service')[0];
    expect(aiBlock).toMatch(/- key: DATABASE_URL\n\s+sync: false/);
    expect(aiBlock).toMatch(/- key: SUPABASE_DATABASE_URL\n\s+sync: false/);

    const aiRender = read('ai_service/render.yaml');
    expect(aiRender).toMatch(/- key: DATABASE_URL\n\s+sync: false/);
    expect(aiRender).toMatch(/- key: SUPABASE_DATABASE_URL\n\s+sync: false/);

    const docs = read('docs/system-design/06-deployment-architecture.md');
    const aiEnv = docs.split('### 2. AI Service')[1].split('### 3. Worker Service')[0];
    expect(aiEnv).toMatch(/`DATABASE_URL`/);
    expect(aiEnv).toMatch(/`SUPABASE_DATABASE_URL`/);
    const required = docs
      .split('#### Required Variables')[1]
      .split('**AI Service**:')[1]
      .split('**Worker Service**:')[0];
    expect(required).toMatch(/DATABASE_URL=/);
    expect(required).toMatch(/SUPABASE_DATABASE_URL=/);
  });
});
