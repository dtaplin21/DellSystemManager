'use strict';

const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const { getRuntime } = require('./helpers/mock-boundary');
const { OWNER_A, OWNER_B, PROJECT_A_ID } = require('./helpers/synthetic-store');

function waitForMessage(ws, predicate, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for websocket message')), timeoutMs);
    const onMessage = (raw) => {
      let parsed;
      try {
        parsed = JSON.parse(String(raw));
      } catch (error) {
        return;
      }
      if (!predicate || predicate(parsed)) {
        clearTimeout(timer);
        ws.off('message', onMessage);
        resolve(parsed);
      }
    };
    ws.on('message', onMessage);
  });
}

function connect(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, { perMessageDeflate: false });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

describe('P2-23 WebSocket project:<projectId> room isolation', () => {
  let server;
  let wss;
  let port;
  let sockets;

  function terminateSockets() {
    (sockets || []).forEach((ws) => {
      try {
        ws.terminate();
      } catch (error) {
        // ignore
      }
    });
    sockets = [];
  }

  beforeAll(async () => {
    getRuntime().reset();
    const { setupWebSocketServer, wsSendToRoom } = require('../../backend/services/websocket');
    server = http.createServer();
    wss = new WebSocketServer({ server });
    setupWebSocketServer(wss);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
    server.__wsSendToRoom = wsSendToRoom;
  });

  afterEach(() => {
    terminateSockets();
  });

  afterAll(async () => {
    terminateSockets();
    if (wss) {
      await new Promise((resolve) => wss.close(resolve));
    }
    if (server) {
      await Promise.race([
        new Promise((resolve) => server.close(resolve)),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
    }
  });

  beforeEach(() => {
    getRuntime().reset();
    sockets = [];
  });

  test('non-owner cannot JOIN_ROOM project:<projectA> or receive that room\'s events', async () => {
    const owner = await connect(port);
    const stranger = await connect(port);
    sockets.push(owner, stranger);

    const ownerAuth = waitForMessage(owner, (msg) => msg.type === 'AUTH_SUCCESS' || msg.type === 'AUTH_FAILURE');
    owner.send(JSON.stringify({ type: 'AUTH', token: OWNER_A.token }));
    await ownerAuth;

    const strangerAuth = waitForMessage(stranger, (msg) => msg.type === 'AUTH_SUCCESS' || msg.type === 'AUTH_FAILURE');
    stranger.send(JSON.stringify({ type: 'AUTH', token: OWNER_B.token }));
    const strangerAuthResult = await strangerAuth;
    expect(strangerAuthResult.type).toBe('AUTH_SUCCESS');

    const joinResultPromise = waitForMessage(
      stranger,
      (msg) => msg.type === 'ROOM_JOINED' || msg.type === 'ROOM_DENIED' || msg.type === 'ERROR',
      1000
    ).catch(() => ({ type: 'NO_JOIN_ACK' }));
    stranger.send(JSON.stringify({ type: 'JOIN_ROOM', room: `project:${PROJECT_A_ID}` }));
    const joinResult = await joinResultPromise;
    expect(joinResult.type).not.toBe('ROOM_JOINED');

    const received = [];
    stranger.on('message', (raw) => received.push(JSON.parse(String(raw))));
    owner.send(JSON.stringify({ type: 'JOIN_ROOM', room: `project:${PROJECT_A_ID}` }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    server.__wsSendToRoom(`project:${PROJECT_A_ID}`, {
      type: 'PROJECT_EVENT',
      projectId: PROJECT_A_ID,
      marker: 'secret-layout-a',
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(JSON.stringify(received)).not.toContain('secret-layout-a');
  });
});
