'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const DEFAULT_REDIS_BIN = '/tmp/dsm-redis-src/redis-7.2.7/src/redis-server';

function resolveRedisServerBin() {
  if (process.env.REDIS_SERVER_BIN && fs.existsSync(process.env.REDIS_SERVER_BIN)) {
    return process.env.REDIS_SERVER_BIN;
  }
  if (fs.existsSync(DEFAULT_REDIS_BIN)) {
    return DEFAULT_REDIS_BIN;
  }
  return null;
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
          return;
        }
        resolve(port);
      });
    });
    server.on('error', reject);
  });
}

function waitForPort(port, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tryConnect = () => {
      const socket = net.connect({ host: '127.0.0.1', port }, () => {
        socket.end();
        resolve();
      });
      socket.on('error', () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`Isolated Redis did not start on port ${port}`));
          return;
        }
        setTimeout(tryConnect, 50);
      });
    };
    tryConnect();
  });
}

async function startIsolatedRedis(options = {}) {
  const bin = resolveRedisServerBin();
  if (!bin) {
    throw new Error(
      'Isolated Redis binary not found. Set REDIS_SERVER_BIN to a local redis-server or valkey-server.'
    );
  }

  const port = options.port || (await getFreePort());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsm-redis-'));
  const args = [
    '--bind',
    '127.0.0.1',
    '--port',
    String(port),
    '--dir',
    dir,
    '--dbfilename',
    'dump.rdb',
    '--save',
    '',
    '--appendonly',
    'no',
    '--protected-mode',
    'yes',
  ];

  if (options.password) {
    args.push('--requirepass', options.password);
  }

  const child = spawn(bin, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const killChild = () => {
    if (child.exitCode === null) {
      try {
        child.kill('SIGKILL');
      } catch (error) {
        // The isolated Redis process may already have exited.
      }
    }
  };
  process.once('exit', killChild);

  let stderr = '';
  child.stderr.on('data', chunk => {
    stderr += String(chunk);
  });

  try {
    await waitForPort(port, 8000);
  } catch (error) {
    child.kill('SIGKILL');
    throw new Error(`${error.message}. ${stderr}`.trim());
  }

  const passwordPart = options.password ? `:${encodeURIComponent(options.password)}@` : '';
  const usernamePart = options.username ? `${encodeURIComponent(options.username)}` : '';
  const authPart = options.password || options.username ? `${usernamePart}${passwordPart}` : '';

  return {
    port,
    dir,
    child,
    url: `redis://${authPart}127.0.0.1:${port}/0`,
    async stop() {
      process.removeListener('exit', killChild);
      if (child.exitCode === null) {
        child.kill('SIGTERM');
        await new Promise(resolve => {
          const timer = setTimeout(() => {
            child.kill('SIGKILL');
            resolve();
          }, 2000);
          child.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function assertIsolatedRedisUrl(redisUrl) {
  const parsed = new URL(redisUrl);
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error('Refusing non-local Redis URL in isolated tests');
  }
}

module.exports = {
  resolveRedisServerBin,
  startIsolatedRedis,
  assertIsolatedRedisUrl,
};
