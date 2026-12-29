const crypto = require('crypto');
const axios = require('axios');
const { sql } = require('drizzle-orm');
const { v4: uuidv4 } = require('uuid');
const { queryWithRetry } = require('../db');
const { requireFlaskAuthorization } = require('./flaskOutboundAuth');
const panelLayoutService = require('./panelLayoutService');
const { FORMS } = require('./excelFormFields');

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });
const isEmpty = value => value === null || value === undefined || String(value).trim() === '';

function logSafe(message, error) {
  if (!error) {
    console.error(message);
    return;
  }
  const status = error.response && error.response.status;
  const code = error.code;
  const detail = error.message || '';
  console.error(message, status || code || detail);
}

function parseJson(value, fallback) {
  if (value === null || value === undefined) {
    return fallback;
  }
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (_error) {
      return fallback;
    }
  }
  return value;
}

function asArray(value) {
  const parsed = parseJson(value, []);
  return Array.isArray(parsed) ? parsed : [];
}

function executeRows(result) {
  if (!result || !Array.isArray(result.rows)) {
    throw new Error('Unexpected database result');
  }
  return result.rows;
}

// ---------- Panel numbers ----------

// "P-012", "Panel 12" and "12" are the same panel. "12A" and "P-1-12" are different ones.
function panelKey(value) {
  const name = String(value ?? '')
    .trim()
    .toUpperCase();
  const match = name.match(/^(?:PANEL|PNL|PN|P)?[\s#._-]*0*(\d+)\s*([A-Z]{0,3})$/);
  return match ? match[1] + match[2] : name.replace(/[\s#]/g, '');
}

function splitPanels(value, formType) {
  let name = String(value ?? '').trim();
  // On seam logs "12-13" means the seam between panels 12 and 13.
  if (formType === 'panel_seaming') {
    name = name.replace(/^(P?-?\d+[A-Z]?)\s*-\s*(P?-?\d+[A-Z]?)$/i, '$1/$2');
  }
  return name
    .split(/[/,;&+]|\band\b/i)
    .map(part => part.trim())
    .filter(Boolean);
}

// ---------- Clean one cell. Returns { value } or { problem }, never a guess. ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const two = n => String(n).padStart(2, '0');

function cleanTime(raw) {
  const m = String(raw)
    .trim()
    .match(/^(\d{1,2}):?(\d{2})(?::\d{2})?\s*([ap])?\.?m?\.?$/i);
  if (!m) {
    return null;
  }
  let hour = Number(m[1]);
  if (m[3]) {
    if (hour < 1 || hour > 12) {
      return null;
    }
    hour = (hour % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  }
  return hour < 24 && Number(m[2]) < 60 ? `${two(hour)}:${m[2]}` : null;
}

function cleanDate(raw) {
  const value = String(raw).trim();
  let m = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(.+))?$/);
  let parts = m && [m[1], m[2], m[3], m[4]];
  if (!parts && (m = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:[\s,]+(.+))?$/))) {
    parts = [m[3].length === 2 ? `20${m[3]}` : m[3], m[1], m[2], m[4]]; // US order: month/day/year
  }
  if (
    !parts &&
    (m = value.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})(?:[\s,]+(.+))?$/i))
  ) {
    parts = [m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2], m[4]];
  }
  if (!parts) {
    return null;
  }
  const [year, month, day] = parts.map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  const clock = parts[3] ? cleanTime(parts[3]) : null;
  if (parts[3] && !clock) {
    return null;
  }
  return { date: `${year}-${two(month)}-${two(day)}`, time: clock };
}

const METRIC_HEADING = /\((m|mm|cm|°?\s*c)\)|\b(meters?|metres?|celsius|kpa|n\/mm)\b/i;

function clean(raw, field, heading) {
  if (field.type === 'number') {
    if (METRIC_HEADING.test(heading)) {
      return { problem: `"${heading}" is metric. ${field.label} needs a converted value` };
    }
    const m = String(raw)
      .trim()
      .match(
        /^(-?[\d,]*\.?\d+)\s*(ft\.?|feet|foot|'|′|°\s*f?|f|deg\.?\s*f?|lbs?(\/in\.?)?|ppi|mils?)?$/i
      );
    return m
      ? { value: Number(m[1].replace(/,/g, '')) }
      : { problem: `${field.label}: "${raw}" is not a number` };
  }
  if (field.type === 'choice') {
    const value = field.options[String(raw).trim().toLowerCase()];
    return value ? { value } : { problem: `${field.label}: "${raw}" is not one of the choices` };
  }
  if (field.type === 'time') {
    const value = cleanTime(raw);
    return value ? { value } : { problem: `Time: "${raw}" was not understood` };
  }
  if (field.type === 'date' || field.type === 'datetime') {
    const value = cleanDate(raw);
    return value
      ? { value }
      : { problem: `${field.label}: "${raw}" is not a date (use month/day/year)` };
  }
  return { value: String(raw).trim().slice(0, 2000) };
}

// ---------- Turn sheet rows into forms and panels. Saves nothing. ----------

// Never trust column choices sent by the browser: keep only real columns and fields.
function readChoices(tables, choices = {}) {
  const size = value => (Number(value) > 0 && Number(value) <= 10000 ? Number(value) : null);
  const sent = new Map((Array.isArray(choices.tables) ? choices.tables : []).map(t => [t.id, t]));
  return {
    createPanels: choices.createPanels !== false,
    defaultWidth: size(choices.defaultWidth),
    defaultLength: size(choices.defaultLength),
    tables: tables.map(table => {
      const from = sent.get(table.id) || table;
      const form = Object.hasOwn(FORMS, from.formType || '') ? FORMS[from.formType] : null;
      const columns = {};
      for (const [index, name] of Object.entries((form && from.columns) || {})) {
        if (
          table.headers[index] !== undefined &&
          Object.hasOwn(form.fields, name) &&
          !Object.values(columns).includes(name)
        ) {
          columns[index] = name;
        }
      }
      return { id: table.id, formType: form ? from.formType : null, columns };
    }),
  };
}

function readRow(table, row, formType, columns) {
  const form = FORMS[formType];
  const raw = {};
  table.headers.forEach((heading, i) => {
    if (!isEmpty(row.cells[i])) {
      raw[heading in raw ? `${heading} (${i + 1})` : heading] = row.cells[i];
    }
  });

  const mapped = {};
  const problems = [];
  const unreadable = new Set();
  for (const [index, name] of Object.entries(columns)) {
    if (isEmpty(row.cells[index])) {
      continue;
    }
    const { value, problem } = clean(row.cells[index], form.fields[name], table.headers[index]);
    if (problem) {
      problems.push(problem);
      unreadable.add(name);
    } else {
      mapped[name] = value;
    }
  }
  for (const name of ['dateTime', 'date']) {
    if (!mapped[name]) {
      continue;
    }
    const clock = mapped.time || mapped[name].time;
    mapped[name] =
      name === 'dateTime' && clock ? `${mapped[name].date}T${clock}` : mapped[name].date;
  }
  delete mapped.time;

  const missing = Object.entries(form.fields).filter(([name]) => isEmpty(mapped[name]));
  const missingKey = missing.find(([, field]) => field.key);
  problems.push(
    ...missing
      .filter(([name, field]) => field.required && !field.key && !unreadable.has(name))
      .map(([, field]) => `${field.label} is empty`)
  );
  const rowKey = crypto
    .createHash('sha256')
    .update(JSON.stringify([formType, Object.entries(raw).sort(([a], [b]) => (a < b ? -1 : 1))]))
    .digest('hex');
  return { raw, mapped, problems, rowKey, missingKey: missingKey && missingKey[1].label };
}

function buildPlan(tables, choices, layoutPanels, importedKeys) {
  const panels = new Map();
  for (const panel of layoutPanels) {
    const key = panelKey(panel.panelNumber || panel.panel_number);
    if (key && !panels.has(key)) {
      panels.set(key, panel.id);
    }
  }
  const seen = new Set(importedKeys);
  const plan = { forms: [], newPanels: [], missingSize: 0, tables: [] };
  const reports = new Map();
  const chosen = new Map(choices.tables.map(t => [t.id, t]));

  // Placement tables go first, so seams and tests in the same file can find the new panels.
  const placementFirst = [...tables].sort(
    (a, b) =>
      (chosen.get(b.id).formType === 'panel_placement') -
      (chosen.get(a.id).formType === 'panel_placement')
  );

  for (const table of placementFirst) {
    const { formType, columns } = chosen.get(table.id);
    const report = { id: table.id, ready: 0, alreadyImported: 0, blocked: [], warnings: [] };
    reports.set(table.id, report);
    if (!formType) {
      continue;
    }

    for (const row of table.rows) {
      const { raw, mapped, problems, rowKey, missingKey } = readRow(table, row, formType, columns);
      if (missingKey) {
        report.blocked.push({ row: row.row, reason: `${missingKey} is empty or unreadable` });
        continue;
      }
      if (seen.has(rowKey)) {
        report.alreadyImported += 1;
        continue;
      }

      const id = uuidv4();
      let panelId = uuidv4(); // trial welds belong to no panel; the column still needs an id, as in the mobile app
      if (formType === 'panel_placement') {
        const key = panelKey(mapped.panelNumber);
        if (!/\d/.test(key)) {
          report.blocked.push({
            row: row.row,
            reason: `"${mapped.panelNumber}" is not a panel number`,
          });
          continue;
        }
        if (!panels.has(key)) {
          if (!choices.createPanels) {
            report.blocked.push({
              row: row.row,
              reason: `Panel ${mapped.panelNumber} is not in the layout`,
            });
            continue;
          }
          const width = mapped.width > 0 ? mapped.width : choices.defaultWidth;
          const length = mapped.length > 0 ? mapped.length : choices.defaultLength;
          if (!width || !length) {
            plan.missingSize += 1;
          }
          panels.set(key, panelId);
          plan.newPanels.push({ id: panelId, formId: id, width, length, mapped });
        }
        panelId = panels.get(key);
      } else if (mapped.panelNumbers) {
        const names = splitPanels(mapped.panelNumbers, formType);
        const unknown = names.filter(name => !panels.has(panelKey(name)));
        if (!names.length || unknown.length) {
          report.blocked.push({
            row: row.row,
            reason: `Panel ${unknown.join(', ') || mapped.panelNumbers} is not in the layout or in this file`,
          });
          continue;
        }
        panelId = panels.get(panelKey(names[0]));
      }

      seen.add(rowKey);
      report.ready += 1;
      if (problems.length) {
        report.warnings.push({ row: row.row, reason: problems.join('; ') });
      }
      plan.forms.push({
        id,
        panelId,
        formType,
        table,
        row: row.row,
        raw,
        mapped,
        rowKey,
        needsReview: problems.length > 0,
      });
    }
  }
  plan.tables = tables.map(table => reports.get(table.id));
  return plan;
}

// The sheet has sizes but no map positions, so new panels are lined up below the existing ones.
function placePanels(newPanels, layoutPanels, layoutWidth) {
  const gap = 10;
  const below = layoutPanels.reduce(
    (max, p) =>
      Math.max(max, Number(p.y || 0) + Math.max(Number(p.width || 0), Number(p.height || 0))),
    0
  );
  let x = 50;
  let y = below + 50;
  let tallest = 0;
  return newPanels.map(({ id, formId, width, length, mapped }) => {
    if (x > 50 && x + width > layoutWidth - 50) {
      x = 50;
      y += tallest + gap;
      tallest = 0;
    }
    const rollNumber = mapped.rollNumber || '';
    const panel = {
      id,
      asbuiltRecordId: formId,
      x,
      y,
      width,
      height: length,
      panelNumber: mapped.panelNumber,
      panel_number: mapped.panelNumber, // the canvas reads panel_number
      rollNumber,
      roll_number: rollNumber,
      date: (mapped.dateTime || '').slice(0, 10),
      location: mapped.locationDescription || '',
      material: mapped.material || '',
      thickness: mapped.thickness || null,
      notes: mapped.locationNote || '',
      shape: 'rectangle',
      rotation: 0,
      fill: '#87CEEB',
      color: '#87CEEB',
      source: 'excel-import',
    };
    x += width + gap;
    tallest = Math.max(tallest, length);
    return panel;
  });
}

// ---------- Upload, preview, commit ----------

const KEYS_SQL = `SELECT raw_data->>'_rowKey' AS key FROM asbuilt_records WHERE project_id = $1 AND raw_data->>'_rowKey' IS NOT NULL AND status <> 'rejected'`;

function describe(row, choices, plan) {
  const tables = asArray(row.tables);
  return {
    importId: row.id,
    fileName: row.file_name,
    choices,
    forms: Object.fromEntries(
      Object.entries(FORMS).map(([key, form]) => [
        key,
        {
          label: form.label,
          fields: Object.fromEntries(
            Object.entries(form.fields).map(([name, f]) => [
              name,
              { label: f.label, key: Boolean(f.key) },
            ])
          ),
        },
      ])
    ),
    tables: tables.map((table, i) => ({
      id: table.id,
      sheet: table.sheet,
      title: table.title,
      headers: table.headers,
      confidence: table.confidence,
      rowCount: table.rows.length,
      samples: table.rows.slice(0, 3).map(r => r.cells),
      ...plan.tables[i],
      blockedCount: plan.tables[i].blocked.length,
      blocked: plan.tables[i].blocked.slice(0, 50),
      warningCount: plan.tables[i].warnings.length,
      warnings: plan.tables[i].warnings.slice(0, 50),
    })),
    formsReady: plan.forms.length,
    newPanels: plan.newPanels.map(p => ({
      panelNumber: p.mapped.panelNumber,
      width: p.width,
      length: p.length,
    })),
    missingSize: plan.missingSize,
  };
}

async function preview(importId, projectId, userId, sentChoices) {
  const {
    rows: [row],
  } = await queryWithRetry(
    'SELECT * FROM excel_imports WHERE id = $1 AND project_id = $2 AND user_id = $3',
    [importId, projectId, userId]
  );
  if (!row) {
    throw fail(404, 'Import not found');
  }
  const tables = asArray(row.tables);
  const {
    rows: [layout],
  } = await queryWithRetry('SELECT panels FROM panel_layouts WHERE project_id = $1', [projectId]);
  const { rows: keys } = await queryWithRetry(KEYS_SQL, [projectId]);
  const choices = readChoices(tables, sentChoices);
  return describe(
    { ...row, tables },
    choices,
    buildPlan(
      tables,
      choices,
      asArray(layout?.panels),
      keys.map(k => k.key)
    )
  );
}

async function analyze({ file, projectId, userId, authorizationHeader }) {
  let tables;
  try {
    const url = `${process.env.AI_SERVICE_URL || 'http://localhost:5001'}/api/ai/excel/analyze`;
    const response = await axios.post(
      url,
      { project_id: projectId, file_base64: file.buffer.toString('base64'), forms: FORMS },
      {
        timeout: 240000,
        maxBodyLength: Infinity,
        headers: requireFlaskAuthorization({ authorizationHeader, userId }),
      }
    );
    tables = response.data && response.data.tables;
  } catch (error) {
    if (error.response?.status === 422) {
      const message = error.response.data && error.response.data.error;
      throw fail(
        422,
        typeof message === 'string' && message ? message : 'The file could not be analyzed.'
      );
    }
    logSafe('[EXCEL IMPORT] AI service call failed:', error);
    throw fail(
      502,
      'The file could not be analyzed right now. Nothing was saved. Please try again.'
    );
  }
  if (!Array.isArray(tables)) {
    logSafe('[EXCEL IMPORT] AI service returned an invalid tables payload');
    throw fail(
      502,
      'The file could not be analyzed right now. Nothing was saved. Please try again.'
    );
  }
  const importId = uuidv4();
  await queryWithRetry(
    'INSERT INTO excel_imports (id, project_id, user_id, file_name, tables) VALUES ($1, $2, $3, $4, $5)',
    [
      importId,
      projectId,
      userId,
      String(file.originalname || 'workbook.xlsx').slice(0, 255),
      JSON.stringify(tables),
    ]
  );
  return preview(importId, projectId, userId);
}

// Everything below happens in one transaction, with the layout locked: all of it is saved, or none of it.
async function commit(importId, projectId, userId, sentChoices, mayCreatePanels) {
  return panelLayoutService._withLockedLayout(
    projectId,
    userId,
    { createIfMissing: true },
    async (tx, layout) => {
      const selected = await tx.execute(sql`
      SELECT * FROM excel_imports WHERE id = ${importId} AND project_id = ${projectId} AND user_id = ${userId} FOR UPDATE`);
      const [row] = executeRows(selected);
      if (!row) {
        throw fail(404, 'Import not found');
      }
      if (row.status === 'imported') {
        return parseJson(row.result, row.result);
      } // a double click or a retry gets the first result back

      const tables = asArray(row.tables);
      const current = asArray(layout.panels);
      const keyResult = await tx.execute(sql`
      SELECT raw_data->>'_rowKey' AS key FROM asbuilt_records
      WHERE project_id = ${projectId} AND raw_data->>'_rowKey' IS NOT NULL AND status <> 'rejected'`);
      const keys = executeRows(keyResult);
      const choices = readChoices(tables, sentChoices);
      const plan = buildPlan(
        tables,
        choices,
        current,
        keys.map(k => k.key)
      );
      if (!plan.forms.length) {
        throw fail(422, 'There are no new rows to import.');
      }
      if (plan.missingSize) {
        throw fail(
          422,
          `${plan.missingSize} new panels have no size in the file. Enter a width and length to use for them.`
        );
      }
      if (plan.newPanels.length && !mayCreatePanels) {
        throw fail(
          403,
          'Creating panels from a file needs a premium subscription. Turn off "Create missing panels" to import the forms only.'
        );
      }

      if (plan.newPanels.length) {
        const added = placePanels(plan.newPanels, current, Number(layout.width) || 4000);
        const bottom = Math.max(...added.map(p => p.y + p.height)) + 50;
        await panelLayoutService._saveLayout(tx, projectId, {
          panels: [...current, ...added],
          height: String(Math.max(Number(layout.height) || 0, bottom)),
        });
      }

      const records = plan.forms.map(f => ({
        id: f.id,
        panel_id: f.panelId,
        domain: f.formType,
        mapped_data: f.mapped,
        requires_review: f.needsReview,
        raw_data: {
          ...f.raw,
          _rowKey: f.rowKey,
          _source: { importId, file: row.file_name, sheet: f.table.sheet, row: f.row },
        },
        ai_confidence: f.table.confidence,
        location_description: f.mapped.locationDescription || null,
        placement_type: f.mapped.placementType
          ? f.mapped.placementType === 'Single Panel'
            ? 'single_panel'
            : 'seam'
          : null,
        location_distance: f.mapped.locationDistance ?? null,
        location_direction: f.mapped.locationDirection?.toLowerCase() || null,
      }));
      await tx.execute(sql`
      INSERT INTO asbuilt_records (id, project_id, panel_id, domain, raw_data, mapped_data, ai_confidence, requires_review,
        created_by, source, status, location_description, placement_type, location_distance, location_direction)
      SELECT r.id, ${projectId}::uuid, r.panel_id, r.domain::asbuilt_domain, r.raw_data, r.mapped_data, r.ai_confidence,
        r.requires_review, ${userId}::uuid, 'import', 'pending', r.location_description, r.placement_type,
        r.location_distance, r.location_direction
      FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS r(id uuid, panel_id uuid, domain text, raw_data jsonb,
        mapped_data jsonb, ai_confidence numeric, requires_review boolean, location_description text, placement_type text,
        location_distance numeric, location_direction text)`);

      // Remember the confirmed columns, replacing any earlier choice for the same heading.
      const learned = tables.flatMap(table => {
        const choice = choices.tables.find(item => item.id === table.id) || {
          formType: null,
          columns: {},
        };
        const { formType, columns } = choice;
        return Object.entries(columns)
          .filter(([index]) => !/^Column \d+$/.test(table.headers[index]))
          .map(([index, field]) => ({
            form_type: formType,
            field,
            content: `${table.headers[index]} (${table.title || table.sheet})`,
          }));
      });
      const learnedJson = JSON.stringify(learned);
      await tx.execute(sql`
      DELETE FROM excel_column_knowledge k WHERE k.user_id = ${userId}
        AND k.content IN (SELECT l.content FROM jsonb_to_recordset(${learnedJson}::jsonb) AS l(form_type text, field text, content text))
        AND (k.form_type, k.field, k.content) NOT IN (SELECT l.form_type, l.field, l.content FROM jsonb_to_recordset(${learnedJson}::jsonb) AS l(form_type text, field text, content text))`);
      await tx.execute(sql`
      INSERT INTO excel_column_knowledge (user_id, form_type, field, content)
      SELECT ${userId}::uuid, l.form_type, l.field, l.content
      FROM jsonb_to_recordset(${learnedJson}::jsonb) AS l(form_type text, field text, content text)
      ON CONFLICT DO NOTHING`);

      const result = {
        formsCreated: records.length,
        panelsCreated: plan.newPanels.length,
        needReview: records.filter(r => r.requires_review).length,
        skipped: plan.tables.reduce((n, t) => n + t.blocked.length + t.alreadyImported, 0),
      };
      await tx.execute(sql`
      UPDATE excel_imports SET status = 'imported', imported_at = NOW(), result = ${JSON.stringify(result)}::jsonb
      WHERE id = ${importId}`);
      return result;
    }
  );
}

module.exports = {
  analyze,
  preview,
  commit,
  buildPlan,
  readChoices,
  panelKey,
  splitPanels,
  cleanDate,
  clean,
  placePanels,
};
