import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { extractServerToken, authenticateServerToken } from '../auth/serverAuth.js';
import type { Hub, ServerConnection } from './hub.js';
import type { JobService } from '../jobs/service.js';
import { upsertServer } from '../store/repositories.js';
import { logger } from '../logger.js';

export interface ServerSocketDeps {
  hub: Hub;
  jobService: JobService;
}

const SILENT_MULTIPLE = 3;
const HEARTBEAT_SECONDS = 20;

/**
 * `/ws/server` — the single outbound socket each game server maintains. Authentication is the
 * per-server bearer token (header or `?token=`). The gateway never dials the server; it answers here.
 */
export async function registerServerSocket(app: FastifyInstance, deps: ServerSocketDeps): Promise<void> {
  app.get('/ws/server', { websocket: true }, (socket: WebSocket, req: FastifyRequest) => {
    void handleConnection(socket, req, deps);
  });

  // Watchdog: close sockets silent for > 3× the heartbeat interval.
  const timer = setInterval(() => {
    deps.hub.sweepStaleServers(SILENT_MULTIPLE * HEARTBEAT_SECONDS * 1000);
  }, 5_000);
  timer.unref?.();
  app.addHook('onClose', async () => clearInterval(timer));
}

async function handleConnection(socket: WebSocket, req: FastifyRequest, deps: ServerSocketDeps): Promise<void> {
  const token = extractServerToken(req);
  if (!token) {
    socket.close(4001, 'missing token');
    return;
  }
  const auth = await authenticateServerToken(token);
  if (!auth) {
    socket.close(4001, 'invalid token');
    return;
  }

  const conn: ServerConnection = {
    serverId: auth.serverId,
    tokenId: auth.tokenId,
    socket,
    connectedAt: Date.now(),
    lastSeenAt: Date.now(),
  };
  deps.hub.addServer(conn);

  // Tell the plugin its identity is accepted; the plugin then sends `hello` with its metadata.
  socket.send(JSON.stringify({ v: 1, type: 'welcome', serverId: auth.serverId }));

  socket.on('message', (raw: Buffer) => {
    conn.lastSeenAt = Date.now();
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      logger.warn({ serverId: auth.serverId }, 'ignoring malformed plugin message');
      return;
    }
    void dispatch(message, conn, deps);
  });

  socket.on('close', () => {
    deps.hub.removeServer(conn);
  });
  socket.on('error', (err: Error) => {
    logger.warn({ err, serverId: auth.serverId }, 'server socket error');
  });
}

async function dispatch(
  message: Record<string, unknown>,
  conn: ServerConnection,
  deps: ServerSocketDeps,
): Promise<void> {
  const type = typeof message.type === 'string' ? message.type : '';
  if (type === 'hello') {
    const name = typeof message.name === 'string' ? message.name : '';
    if (name) {
      await upsertServer({ id: conn.serverId, name }).catch(() => undefined);
    }
    logger.info({ serverId: conn.serverId, name }, 'plugin hello');
    return;
  }
  if (type === 'heartbeat') {
    conn.socket.send(JSON.stringify({ v: 1, type: 'pong' }));
    return;
  }
  await deps.jobService.onServerMessage(conn.serverId, message);
}
