const { db, supabase, queryWithRetry } = require('../db');
const { users } = require('../db/schema');
const { eq } = require('drizzle-orm');
const logger = require('../lib/logger');

const connections = new Map();
const rooms = new Map();
let connectionSeq = 0;

function nextConnectionId() {
  connectionSeq += 1;
  return `ws-${Date.now()}-${connectionSeq}`;
}

function readField(data, key) {
  if (!data || typeof data !== 'object') {
    return undefined;
  }
  if (data[key] !== undefined) {
    return data[key];
  }
  if (data.data && typeof data.data === 'object') {
    return data.data[key];
  }
  return undefined;
}

function extractBearerToken(data) {
  const direct = readField(data, 'token');
  if (typeof direct === 'string' && direct.trim()) {
    return direct.trim().replace(/^Bearer\s+/i, '');
  }

  const authorization = readField(data, 'authorization') || readField(data, 'Authorization');
  if (typeof authorization === 'string') {
    const match = authorization.match(/^Bearer\s+(\S.*)$/i);
    if (match) {
      return match[1].trim();
    }
  }

  return null;
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function setupWebSocketServer(wss) {
  wss.on('connection', (ws) => {
    logger.info('WebSocket client connected');

    const connectionId = nextConnectionId();
    const connectionInfo = {
      id: connectionId,
      ws,
      userId: null,
      authenticated: false,
    };
    connections.set(connectionId, connectionInfo);

    ws.on('message', async (message) => {
      try {
        const data = JSON.parse(message);
        const current = getConnectionByWs(ws);

        if (!current) {
          logger.warn('WebSocket connection not found in connections map');
          return;
        }

        switch (data.type) {
          case 'AUTH':
            await handleAuth(current, data);
            break;
          case 'JOIN_ROOM':
            await handleJoinRoom(current, data);
            break;
          case 'LEAVE_ROOM':
            handleLeaveRoom(current, data);
            break;
          case 'PANEL_UPDATE':
            await handlePanelUpdate(current, data);
            break;
          default:
            logger.debug('Unhandled WebSocket message type', { type: data.type });
        }
      } catch (error) {
        logger.error('Error handling WebSocket message', {
          error: {
            message: error.message,
          },
        });
      }
    });

    ws.on('close', () => {
      cleanupConnection(ws);
      logger.info('WebSocket client disconnected');
    });
  });
}

async function handleAuth(connectionInfo, data) {
  try {
    const token = extractBearerToken(data);
    if (!token) {
      sendJson(connectionInfo.ws, {
        type: 'AUTH_FAILURE',
        data: { error: 'Authentication token required' },
      });
      return;
    }

    const result = await supabase.auth.getUser(token);
    const supabaseUser = result?.data?.user;
    if (result?.error || !supabaseUser?.id) {
      sendJson(connectionInfo.ws, {
        type: 'AUTH_FAILURE',
        data: { error: 'Invalid token' },
      });
      return;
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, supabaseUser.id));

    if (!user) {
      sendJson(connectionInfo.ws, {
        type: 'AUTH_FAILURE',
        data: { error: 'User not found in database' },
      });
      return;
    }

    connectionInfo.userId = supabaseUser.id;
    connectionInfo.authenticated = true;

    sendJson(connectionInfo.ws, {
      type: 'AUTH_SUCCESS',
      message: 'Successfully authenticated',
    });

    logger.debug('WebSocket authentication succeeded', { userId: connectionInfo.userId });
  } catch (error) {
    logger.error('WebSocket authentication error', {
      error: { message: error.message },
    });
    sendJson(connectionInfo.ws, {
      type: 'AUTH_FAILURE',
      data: { error: 'Authentication failed' },
    });
  }
}

function projectIdFromRoom(room) {
  if (typeof room !== 'string') {
    return null;
  }

  const trimmed = room.trim();
  const prefixes = ['panel_layout_', 'project:', 'project_'];
  for (const prefix of prefixes) {
    if (trimmed.startsWith(prefix)) {
      const projectId = trimmed.slice(prefix.length).trim();
      return projectId || null;
    }
  }

  const scopedMatch = trimmed.match(/(?:^|[:/_-])project[:/_-]?([0-9a-fA-F-]{36})$/);
  if (scopedMatch) {
    return scopedMatch[1];
  }

  return null;
}

async function userOwnsProject(userId, projectId) {
  if (!userId || !projectId) {
    return false;
  }

  const result = await queryWithRetry(
    `SELECT id, user_id
     FROM projects
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [projectId, userId],
    3
  );

  return Boolean(result.rows[0]);
}

async function handleJoinRoom(connectionInfo, data) {
  if (!connectionInfo.authenticated) {
    logger.warn('Unauthenticated WebSocket client tried to join room');
    sendJson(connectionInfo.ws, {
      type: 'ROOM_DENIED',
      data: { error: 'Authentication required' },
    });
    return;
  }

  const room = readField(data, 'room');
  if (!room) {
    logger.warn('No room specified for WebSocket join');
    sendJson(connectionInfo.ws, {
      type: 'ERROR',
      data: { error: 'Room is required' },
    });
    return;
  }

  const projectId = projectIdFromRoom(room);
  if (!projectId) {
    sendJson(connectionInfo.ws, {
      type: 'ROOM_DENIED',
      room,
      data: { error: 'Room not allowed' },
    });
    return;
  }

  const ownsProject = await userOwnsProject(connectionInfo.userId, projectId);
  if (!ownsProject) {
    sendJson(connectionInfo.ws, {
      type: 'ROOM_DENIED',
      room,
      data: { error: 'Project not found' },
    });
    return;
  }

  if (!rooms.has(room)) {
    rooms.set(room, new Set());
  }

  rooms.get(room).add(connectionInfo.id);

  logger.debug('User joined WebSocket room', {
    userId: connectionInfo.userId,
    room,
  });

  sendJson(connectionInfo.ws, {
    type: 'ROOM_JOINED',
    room,
  });
}

function handleLeaveRoom(connectionInfo, data) {
  if (!connectionInfo.authenticated) return;

  const room = readField(data, 'room');
  if (!room || !rooms.has(room)) return;

  rooms.get(room).delete(connectionInfo.id);

  if (rooms.get(room).size === 0) {
    rooms.delete(room);
  }
}

async function handlePanelUpdate(connectionInfo, data) {
  if (!connectionInfo.authenticated) return;

  const projectId = readField(data, 'projectId');
  if (!projectId) return;

  const ownsProject = await userOwnsProject(connectionInfo.userId, projectId);
  if (!ownsProject) {
    sendJson(connectionInfo.ws, {
      type: 'ERROR',
      data: { error: 'Project not found' },
    });
    return;
  }

  const room = `panel_layout_${projectId}`;
  if (!rooms.get(room)?.has(connectionInfo.id)) {
    return;
  }

  wsSendToRoom(room, data, connectionInfo.id);
}

function wsSendToRoom(room, message, excludeConnectionId = null) {
  if (!rooms.has(room)) return;

  const roomMembers = rooms.get(room);

  for (const connectionId of roomMembers) {
    if (excludeConnectionId && connectionId === excludeConnectionId) {
      continue;
    }

    const connection = connections.get(connectionId);
    if (connection && connection.ws.readyState === 1) {
      connection.ws.send(JSON.stringify(message));
    }
  }
}

function getConnectionByWs(ws) {
  for (const info of connections.values()) {
    if (info.ws === ws) {
      return info;
    }
  }
  return null;
}

function cleanupConnection(ws) {
  const connectionInfo = getConnectionByWs(ws);
  if (!connectionInfo) return;

  for (const [roomName, members] of rooms.entries()) {
    if (members.has(connectionInfo.id)) {
      members.delete(connectionInfo.id);
      if (members.size === 0) {
        rooms.delete(roomName);
      }
    }
  }

  connections.delete(connectionInfo.id);
}

module.exports = { setupWebSocketServer, wsSendToRoom };
