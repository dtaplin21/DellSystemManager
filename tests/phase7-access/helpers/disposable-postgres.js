'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

const CANDIDATE_BIN_DIRS = [
  process.env.PHASE7_PG_BIN,
  '/Volumes/Postgres-3.0-19/Postgres.app/Contents/Versions/19/bin',
  path.join(
    os.homedir(),
    '.local/share/procore-asbuilt/pg/node_modules/@embedded-postgres/darwin-arm64/native/bin'
  ),
].filter(Boolean);

function findPgBinDir() {
  for (const dir of CANDIDATE_BIN_DIRS) {
    if (fs.existsSync(path.join(dir, 'initdb')) && fs.existsSync(path.join(dir, 'pg_ctl'))) {
      return dir;
    }
  }
  throw new Error('PHASE7: no local Postgres binaries found for a disposable cluster');
}

function run(bin, args, options = {}) {
  const result = spawnSync(bin, args, {
    encoding: 'utf8',
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(
      `PHASE7: ${path.basename(bin)} ${args.join(' ')} failed: ${result.stderr || result.stdout || result.error}`
    );
  }
  return result;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && address.port;
      server.close(error => {
        if (error) {
          reject(error);
        } else {
          resolve(port);
        }
      });
    });
    server.on('error', reject);
  });
}

async function startDisposablePostgres() {
  const externalUrl = process.env.PHASE7_DATABASE_URL || process.env.CI_DATABASE_URL;
  if (externalUrl) {
    return {
      binDir: null,
      dataDir: null,
      port: null,
      databaseUrl: externalUrl,
      async stop() {},
    };
  }

  const binDir = findPgBinDir();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-pg-'));
  const port = await getFreePort();
  const initdb = path.join(binDir, 'initdb');
  const pgCtl = path.join(binDir, 'pg_ctl');
  const createdb = path.join(binDir, 'createdb');

  run(initdb, ['-D', dataDir, '-U', 'phase7', '--auth=trust', '--no-instructions']);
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
  run(createdb, ['-h', '127.0.0.1', '-p', String(port), '-U', 'phase7', 'phase7']);

  return {
    binDir,
    dataDir,
    port,
    databaseUrl: `postgresql://phase7@127.0.0.1:${port}/phase7`,
    async stop() {
      spawnSync(pgCtl, ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { encoding: 'utf8' });
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

module.exports = {
  startDisposablePostgres,
};
