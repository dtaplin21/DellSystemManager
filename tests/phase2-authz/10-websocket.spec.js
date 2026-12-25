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

describe('P2-10 WebSocket authentication and room isolation', () => {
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
    const { setupWebSocketServer } = require('../../backend/services/websocket');
    server = http.createServer();
    wss = new WebSocketServer({ server });
    setupWebSocketServer(wss);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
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

  test('AUTH with only client userId fails', async () => {
    const ws = await connect(port);
    sockets.push(ws);
    const pending = waitForMessage(ws, (msg) => msg.type === 'AUTH_SUCCESS' || msg.type === 'AUTH_FAILURE');
    ws.send(JSON.stringify({ type: 'AUTH', userId: OWNER_A.id }));
    let result;
    try {
      result = await pending;
    } catch (error) {
      result = { type: 'NO_RESPONSE' };
    }
    expect(result.type).not.toBe('AUTH_SUCCESS');
  });

  test('token AUTH succeeds for synthetic user', async () => {
    const ws = await connect(port);
    sockets.push(ws);
    const pending = waitForMessage(ws, (msg) => msg.type === 'AUTH_SUCCESS' || msg.type === 'AUTH_FAILURE');
    ws.send(JSON.stringify({ type: 'AUTH', token: OWNER_A.token }));
    const result = await pending;
    expect(result.type).toBe('AUTH_SUCCESS');
  });

  test('client-supplied userId is ignored when a token is present', async () => {
    const ws = await connect(port);
    sockets.push(ws);
    const pending = waitForMessage(ws, (msg) => msg.type === 'AUTH_SUCCESS' || msg.type === 'AUTH_FAILURE');
    ws.send(JSON.stringify({ type: 'AUTH', token: OWNER_B.token, userId: OWNER_A.id }));
    const result = await pending;
    expect(result.type).toBe('AUTH_SUCCESS');

    const other = await connect(port);
    sockets.push(other);
    const otherAuth = waitForMessage(other, (msg) => msg.type === 'AUTH_SUCCESS' || msg.type === 'AUTH_FAILURE');
    other.send(JSON.stringify({ type: 'AUTH', token: OWNER_A.token }));
    await otherAuth;

    const leaked = [];
    other.on('message', (raw) => leaked.push(JSON.parse(String(raw))));
    ws.send(JSON.stringify({ type: 'JOIN_ROOM', room: `panel_layout_${PROJECT_A_ID}` }));
    ws.send(JSON.stringify({ type: 'PANEL_UPDATE', projectId: PROJECT_A_ID, marker: 'from-b-impersonating-a' }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(JSON.stringify(leaked)).not.toContain('from-b-impersonating-a');
  });

  test('non-owner cannot JOIN_ROOM panel_layout_<projectIdA> or receive PANEL_UPDATE for A', async () => {
    const owner = await connect(port);
    const stranger = await connect(port);
    sockets.push(owner, stranger);

    const ownerAuth = waitForMessage(owner, (msg) => msg.type === 'AUTH_SUCCESS' || msg.type === 'AUTH_FAILURE');
    owner.send(JSON.stringify({ type: 'AUTH', token: OWNER_A.token, userId: OWNER_A.id }));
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
    stranger.send(JSON.stringify({ type: 'JOIN_ROOM', room: `panel_layout_${PROJECT_A_ID}` }));
    const joinResult = await joinResultPromise;
    expect(joinResult.type).not.toBe('ROOM_JOINED');

    const received = [];
    stranger.on('message', (raw) => received.push(JSON.parse(String(raw))));
    owner.send(JSON.stringify({ type: 'JOIN_ROOM', room: `panel_layout_${PROJECT_A_ID}` }));
    owner.send(JSON.stringify({ type: 'PANEL_UPDATE', projectId: PROJECT_A_ID, marker: 'secret-layout-a' }));
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(JSON.stringify(received)).not.toContain('secret-layout-a');
  });
});
