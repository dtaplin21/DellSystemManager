'use strict';

const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const { getRuntime } = require('./helpers/mock-boundary');
const { OWNER_A } = require('./helpers/synthetic-store');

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

describe('P2-31 WebSocket unrecognized rooms are denied', () => {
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

  test.each(['admin', 'global', 'notifications', 'all-projects'])(
    'authenticated client cannot join unrecognized room %s or receive that room\'s events',
    async (room) => {
      const client = await connect(port);
      sockets.push(client);

      const auth = waitForMessage(client, (msg) => msg.type === 'AUTH_SUCCESS' || msg.type === 'AUTH_FAILURE');
      client.send(JSON.stringify({ type: 'AUTH', token: OWNER_A.token }));
      const authResult = await auth;
      expect(authResult.type).toBe('AUTH_SUCCESS');

      const joinResultPromise = waitForMessage(
        client,
        (msg) => msg.type === 'ROOM_JOINED' || msg.type === 'ROOM_DENIED' || msg.type === 'ERROR',
        1000
      ).catch(() => ({ type: 'NO_JOIN_ACK' }));
      client.send(JSON.stringify({ type: 'JOIN_ROOM', room }));
      const joinResult = await joinResultPromise;
      expect(joinResult.type).not.toBe('ROOM_JOINED');

      const received = [];
      client.on('message', (raw) => received.push(JSON.parse(String(raw))));
      server.__wsSendToRoom(room, {
        type: 'UNSCOPED_EVENT',
        marker: 'secret-unscoped-room',
      });
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(JSON.stringify(received)).not.toContain('secret-unscoped-room');
    }
  );
});
