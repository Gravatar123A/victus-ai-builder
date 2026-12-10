import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import { describe, expect, it, vi } from 'vitest';
import { registerServerRoutes } from '../src/routes/servers.js';
import { Hub, type HubSocket } from '../src/ws/hub.js';
import { GatewayError } from '../src/errors.js';
import type { Config } from '../src/config.js';

// The route module reads repositories at call time; stub them so the test needs no database.
vi.mock('../src/store/repositories.js', () => ({
  recordAudit: vi.fn(async () => undefined),
  getServer: vi.fn(async () => null),
  listServers: vi.fn(async () => []),
  listServerTokens: vi.fn(async () => []),
  createServerToken: vi.fn(async () => undefined),
  revokeServerTokens: vi.fn(async () => undefined),
  setServerByoKey: vi.fn(async () => undefined),
  setServerDisabled: vi.fn(async () => undefined),
  upsertServer: vi.fn(async () => undefined),
}));

class StubSocket implements HubSocket {
  readonly sent: string[] = [];
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    /* noop */
  }
  last(): Record<string, unknown> {
    return JSON.parse(this.sent.at(-1)!);
  }
}

const JWT_SECRET = 'test-secret';
const config = { secrets: { panelShared: 'shared-secret' } } as unknown as Config;

/** Mirror the gateway's real error mapping so GatewayError statuses survive in the test app. */
async function makeApp(hub: Hub) {
  const app = Fastify();
  await app.register(jwt, { secret: JWT_SECRET });
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof GatewayError) {
      reply.code(err.status).send({ error: { code: err.code, message: err.message } });
      return;
    }
    reply.code(500).send({ error: { code: 'internal', message: 'internal error' } });
  });
  await registerServerRoutes(app, { config, hub });
  return app;
}

describe('POST /api/v1/servers/:id/config/reload', () => {
  it('relays config.reload to every connected plugin and reports delivery', async () => {
    const hub = new Hub();
    const socket = new StubSocket();
    hub.addServer({ serverId: 'srv-1', tokenId: 1, socket, connectedAt: 0, lastSeenAt: Date.now() });
    const app = await makeApp(hub);
    const token = app.jwt.sign({ sub: 'u_admin', isRootAdmin: true });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/servers/srv-1/config/reload',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ delivered: 1 });
    expect(socket.last()).toMatchObject({ v: 1, type: 'config.reload' });
    await app.close();
  });

  it('returns delivered: 0 when the server is offline', async () => {
    const app = await makeApp(new Hub());
    const token = app.jwt.sign({ sub: 'u_admin', isRootAdmin: true });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/servers/none/config/reload',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ delivered: 0 });
    await app.close();
  });

  it('forbids callers without the admin permission, and rejects anonymous calls', async () => {
    const app = await makeApp(new Hub());
    const viewer = app.jwt.sign({ sub: 'u_view', permissions: ['view'] });

    const forbidden = await app.inject({
      method: 'POST',
      url: '/api/v1/servers/srv-1/config/reload',
      headers: { authorization: `Bearer ${viewer}` },
    });
    expect(forbidden.statusCode).toBe(403);

    const anonymous = await app.inject({ method: 'POST', url: '/api/v1/servers/srv-1/config/reload' });
    expect(anonymous.statusCode).toBe(401);
    await app.close();
  });
});
