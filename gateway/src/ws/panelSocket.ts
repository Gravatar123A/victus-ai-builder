import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import type { Hub, PanelConnection } from './hub.js';
import { assertServerScope, hasBuilderPermission, type PanelClaims } from '../auth/panelAuth.js';
import { verifyPanelJwt } from '../auth/panelJwt.js';
import { logger } from '../logger.js';

export interface PanelSocketDeps {
  hub: Hub;
  panelJwtSecret: string;
}

/**
 * `/ws/panel?serverId=<uuid>` — the panel UI's live channel: stage events, previews, job results.
 * Authenticated with the panel JWT. A panel user must hold the `view` permission for the server.
 */
export async function registerPanelSocket(app: FastifyInstance, deps: PanelSocketDeps): Promise<void> {
  app.get('/ws/panel', { websocket: true }, (socket: WebSocket, req: FastifyRequest) => {
    void handle(socket, req, deps);
  });
}

async function handle(socket: WebSocket, req: FastifyRequest, deps: PanelSocketDeps): Promise<void> {
  // WS upgrade cannot carry a normal body hook; verify the token from the query or header here.
  const token =
    (typeof (req.query as Record<string, unknown>)?.token === 'string'
      ? ((req.query as Record<string, unknown>).token as string)
      : undefined) ?? bearer(req);
  const claims = await verify(token, deps.panelJwtSecret);
  if (!claims) {
    socket.close(4001, 'unauthorized');
    return;
  }
  if ((!claims.serverId && !claims.isRootAdmin) || !hasBuilderPermission({ panelUser: claims } as FastifyRequest, 'view')) {
    socket.close(4003, 'forbidden');
    return;
  }

  const conn: PanelConnection = {
    panelUserId: claims.sub,
    socket,
    subscriptions: new Set<string>(),
  };
  const initial = typeof (req.query as Record<string, unknown>)?.serverId === 'string'
    ? ((req.query as Record<string, unknown>).serverId as string)
    : undefined;
  if (initial) {
    try { assertServerScope(claims, initial); } catch {
      socket.close(4003, 'forbidden');
      return;
    }
    conn.subscriptions.add(initial);
  }
  deps.hub.addPanel(conn);
  socket.send(JSON.stringify({ v: 1, type: 'panel.welcome', subscriptions: [...conn.subscriptions] }));

  socket.on('message', (raw: Buffer) => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const type = typeof message.type === 'string' ? message.type : '';
    const serverId = typeof message.serverId === 'string' ? message.serverId : '';
    if (type === 'subscribe' && serverId) {
      try { assertServerScope(claims, serverId); } catch {
        socket.close(4003, 'forbidden');
        return;
      }
      conn.subscriptions.add(serverId);
    } else if (type === 'unsubscribe' && serverId) {
      conn.subscriptions.delete(serverId);
    } else if (type === 'ping') {
      socket.send(JSON.stringify({ v: 1, type: 'pong' }));
    }
  });
  socket.on('close', () => deps.hub.removePanel(conn));
  socket.on('error', (err: Error) => logger.warn({ err }, 'panel socket error'));
}

function bearer(req: FastifyRequest): string | undefined {
  const auth = req.headers['authorization'];
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return undefined;
}

async function verify(token: string | undefined, secret: string): Promise<PanelClaims | null> {
  if (!token) {
    return null;
  }
  try {
    return verifyPanelJwt(token, secret);
  } catch {
    return null;
  }
}
