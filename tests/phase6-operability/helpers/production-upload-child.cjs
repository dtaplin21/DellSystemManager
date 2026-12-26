'use strict';

/**
 * Child-process harness for the production / required-durable upload path.
 * In-process Jest isolation refuses NODE_ENV=production; this child is allowed
 * to run as production only with disposable sentinel URLs and no object store.
 */

const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(__dirname, '../../..');
const SENTINEL_DATABASE_URL =
  'postgresql://phase6_operability_mock:unused@127.0.0.1:1/phase6_operability_disposable_mock';
const SENTINEL_SUPABASE_URL = 'https://phase6-operability.example.test';
const SENTINEL_REDIS_URL = 'redis://127.0.0.1:1/phase6_operability_disposable_mock';
const PROJECT_A_ID = '66666666-6666-4666-8666-666666666666';
const OWNER_A = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'owner-a@example.test',
  display_name: 'Owner A',
  displayName: 'Owner A',
  company: 'Synthetic Customer A',
  token: 'synthetic-owner-a-token',
};
const UPLOAD_BODY = 'phase6-operability-production-upload';
const UPLOAD_NAME = 'phase6-operability-production.txt';

const BLOCKED_SECRET_BASENAMES = new Set(['.env', '.env.local', '.env.local.backup', '.env.playwright']);

function isBlockedSecretPath(filePath) {
  if (!filePath) return false;
  const resolved = path.resolve(String(filePath));
  const base = path.basename(resolved);
  if (BLOCKED_SECRET_BASENAMES.has(base)) return true;
  return (
    resolved.includes(`${path.sep}.grok${path.sep}secrets${path.sep}`) ||
    resolved.endsWith(`${path.sep}.grok${path.sep}secrets`)
  );
}

function assertChildIsolation() {
  if (process.env.PHASE6_OPERABILITY_CHILD !== '1') {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: production upload child refused to start');
  }
  if (process.env.NODE_ENV !== 'production') {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: production upload child requires NODE_ENV=production');
  }
  if (process.env.DATABASE_URL !== SENTINEL_DATABASE_URL) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: child DATABASE_URL is not the disposable sentinel');
  }
  if (process.env.SUPABASE_URL !== SENTINEL_SUPABASE_URL) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: child SUPABASE_URL is not the synthetic test URL');
  }
  if (process.env.REDIS_URL !== SENTINEL_REDIS_URL) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: child REDIS_URL is not the disposable sentinel');
  }
  if (process.env.S3_BUCKET || process.env.OBJECT_STORE_BUCKET || process.env.STORAGE_BUCKET || process.env.AWS_ACCESS_KEY_ID) {
    throw new Error('PHASE6_OPERABILITY_ISOLATION: child refused a configured production object store');
  }
}

function redirectLogsToStderr() {
  ['log', 'info', 'warn', 'error', 'debug'].forEach((methodName) => {
    console[methodName] = (...args) => {
      process.stderr.write(`${args.map((value) => String(value)).join(' ')}\n`);
    };
  });
}

function writeResult(payload) {
  const serialized = JSON.stringify(payload);
  if (process.env.PHASE6_UPLOAD_RESULT_PATH) {
    fs.writeFileSync(process.env.PHASE6_UPLOAD_RESULT_PATH, serialized);
  }
  process.stdout.write(`PHASE6_UPLOAD_RESULT:${serialized}\n`);
}

function installGuards() {
  const dotenv = require('dotenv');
  dotenv.config = function guardedDotenvConfig() {
    return { parsed: {} };
  };
  dotenv.configDotenv = dotenv.config;

  ['readFileSync', 'readFile', 'createReadStream', 'openSync', 'open'].forEach((methodName) => {
    const original = fs[methodName];
    fs[methodName] = function guarded(...args) {
      if (isBlockedSecretPath(args[0])) {
        throw new Error('PHASE6_OPERABILITY_ISOLATION: refused opening a secret environment or credentials file');
      }
      return original.apply(this, args);
    };
  });
}

function createMockDb() {
  const store = {
    users: [{ ...OWNER_A }],
    projects: [
      {
        id: PROJECT_A_ID,
        user_id: OWNER_A.id,
        userId: OWNER_A.id,
        name: 'Owner A Project',
        description: 'Synthetic project for owner A',
        location: 'Test Site A',
        status: 'active',
      },
    ],
    documents: [],
  };

  function tableName(table) {
    if (!table) return '';
    return table[Symbol.for('drizzle:Name')] || table[Symbol.for('drizzle:OriginalName')] || table.name || '';
  }

  function extractFilters(condition) {
    const filters = [];
    const columns = [];
    const params = [];
    function walk(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (node.queryChunks) walk(node.queryChunks);
      const ctor = node.constructor && node.constructor.name;
      if (typeof node.name === 'string' && (ctor === 'PgUUID' || ctor === 'PgText' || ctor === 'PgVarchar' || node.columnType)) {
        columns.push(node.name);
      }
      if (ctor === 'Param' && Object.prototype.hasOwnProperty.call(node, 'value')) {
        params.push(node.value);
      }
    }
    walk(condition);
    const count = Math.min(columns.length, params.length);
    for (let i = 0; i < count; i += 1) {
      filters.push({ column: columns[i], value: params[i] });
    }
    return filters;
  }

  function camelize(column) {
    return String(column).replace(/_([a-z])/g, (_, ch) => ch.toUpperCase());
  }

  function rowValue(row, column) {
    if (Object.prototype.hasOwnProperty.call(row, column)) return row[column];
    const camel = camelize(column);
    if (Object.prototype.hasOwnProperty.call(row, camel)) return row[camel];
    return undefined;
  }

  function collectionForTable(name) {
    if (name === 'users') return store.users;
    if (name === 'projects') return store.projects;
    if (name === 'documents') return store.documents;
    return [];
  }

  async function queryWithRetry(sql, params = []) {
    const normalized = String(sql).replace(/\s+/g, ' ').trim().toLowerCase();
    if (normalized.includes('from users') && normalized.includes('where id')) {
      const user = store.users.find((row) => row.id === params[0]);
      return { rows: user ? [user] : [] };
    }
    if (normalized.includes('from projects') && normalized.includes('where id') && normalized.includes('user_id')) {
      const project = store.projects.find(
        (row) => row.id === params[0] && (row.user_id === params[1] || row.userId === params[1])
      );
      return { rows: project ? [project] : [] };
    }
    return { rows: [] };
  }

  function runSelect(table, condition) {
    const name = tableName(table);
    const filters = extractFilters(condition);
    return collectionForTable(name).filter((row) => filters.every((filter) => rowValue(row, filter.column) === filter.value));
  }

  function runInsert(table, values) {
    const name = tableName(table);
    const row = { ...values };
    collectionForTable(name).push(row);
    return [row];
  }

  function thenable(executor) {
    const promise = Promise.resolve().then(executor);
    return {
      then: promise.then.bind(promise),
      catch: promise.catch.bind(promise),
      finally: promise.finally.bind(promise),
    };
  }

  const db = {
    select() {
      return {
        from(table) {
          const builderState = { table, condition: null };
          const builder = {
            where(nextCondition) {
              builderState.condition = nextCondition;
              return builder;
            },
            limit() {
              return builder;
            },
            then(resolve, reject) {
              return thenable(() => runSelect(builderState.table, builderState.condition)).then(resolve, reject);
            },
            catch(reject) {
              return thenable(() => runSelect(builderState.table, builderState.condition)).catch(reject);
            },
          };
          return builder;
        },
      };
    },
    insert(table) {
      return {
        values(values) {
          const exec = () => runInsert(table, values);
          return {
            returning() {
              return thenable(exec);
            },
            then(resolve, reject) {
              return thenable(exec).then(resolve, reject);
            },
            catch(reject) {
              return thenable(exec).catch(reject);
            },
          };
        },
      };
    },
    update() {
      return {
        set() {
          return {
            where() {
              return thenable(() => []);
            },
          };
        },
      };
    },
  };

  const supabase = {
    auth: {
      async getUser(token) {
        if (token !== OWNER_A.token) {
          return { data: { user: null }, error: { message: 'invalid token', status: 401 } };
        }
        return {
          data: {
            user: {
              id: OWNER_A.id,
              email: OWNER_A.email,
              user_metadata: { display_name: OWNER_A.display_name, company: OWNER_A.company },
            },
          },
          error: null,
        };
      },
    },
  };

  return {
    __phase6OperabilityMock: true,
    db,
    supabase,
    pool: {
      async connect() {
        return { query: queryWithRetry, release() {} };
      },
      query: queryWithRetry,
      async end() {},
      on() {
        return this;
      },
    },
    queryWithRetry,
    async connectToDatabase() {
      return true;
    },
  };
}

function installMockDb() {
  const mockDb = createMockDb();
  const documentService = {
    async extractTextFromFile() {
      return 'synthetic extracted text';
    },
  };
  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    const parentFile = parent && parent.filename ? parent.filename : '';
    if (
      parentFile.includes(`${path.sep}backend${path.sep}`) &&
      (request === '../db' || request === '../db/index' || request === '../../db' || request === '../../db/index')
    ) {
      return mockDb;
    }
    if (parentFile.includes(`${path.sep}backend${path.sep}`) && request === '../services/documentService') {
      return documentService;
    }
    return originalLoad(request, parent, isMain);
  };
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((name) => path.join(dir, name));
}

async function main() {
  assertChildIsolation();
  redirectLogsToStderr();
  installGuards();
  installMockDb();

  const uploadsDir = path.join(ROOT, 'backend/uploads', PROJECT_A_ID);
  const createdDir = !fs.existsSync(uploadsDir);
  fs.mkdirSync(uploadsDir, { recursive: true });
  const before = new Set(listFiles(uploadsDir));

  const express = require('express');
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api/documents', require(path.join(ROOT, 'backend/routes/documents')));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    res.status(500).json({ message: 'Internal server error' });
  });

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  try {
    const address = server.address();
    const form = new FormData();
    form.append('documents', new Blob([UPLOAD_BODY], { type: 'text/plain' }), UPLOAD_NAME);
    const response = await fetch(`http://127.0.0.1:${address.port}/api/documents/${PROJECT_A_ID}/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${OWNER_A.token}` },
      body: form,
    });
    const text = await response.text();
    const created = listFiles(uploadsDir).filter((filePath) => !before.has(filePath));
    const persistedLocally = created.some((filePath) => {
      try {
        return fs.readFileSync(filePath, 'utf8') === UPLOAD_BODY;
      } catch (error) {
        return false;
      }
    });

    created.forEach((filePath) => {
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        fs.unlinkSync(filePath);
      }
    });
    if (createdDir && fs.existsSync(uploadsDir) && listFiles(uploadsDir).length === 0) {
      fs.rmdirSync(uploadsDir);
    }

    writeResult({
      nodeEnv: process.env.NODE_ENV,
      storageRequireDurable: process.env.STORAGE_REQUIRE_DURABLE,
      status: response.status,
      persistedLocally,
      createdCount: created.length,
      bodyPreview: text.slice(0, 200),
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  process.stderr.write(String(error && error.stack ? error.stack : error));
  process.exit(1);
});
