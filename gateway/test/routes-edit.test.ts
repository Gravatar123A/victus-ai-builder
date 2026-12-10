import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import { describe, expect, it, vi } from 'vitest';
import { registerEditRoutes } from '../src/routes/edits.js';
import { Hub } from '../src/ws/hub.js';
import { GatewayError } from '../src/errors.js';
import type { JobService } from '../src/jobs/service.js';
import type { RegionScan } from '../src/dsl/scan.js';

vi.mock('../src/store/repositories.js', () => ({
  recordAudit: vi.fn(async () => undefined),
  getJob: vi.fn(async () => ({ serverId: 'srv-1' })),
}));

const JWT_SECRET = 'test-secret';

const SCAN: RegionScan = {
  origin: { x: 0, y: 64, z: 0 },
  size: { x: 3, y: 3, z: 3 },
  palette: [{ key: '_air', block: 'minecraft:air' }],
  layers: [],
  features: [],
  overhangs: [],
  stats: { solidBlocks: 0, dominantKey: '_air', height: 0, floorY: null, unloadedColumns: 0 },
};

function makeService() {
  return {
    requestRegionScan: vi.fn(async () => SCAN),
    submitEdit: vi.fn(async () => ({ jobId: 'job-1', accepted: true })),
    historyAction: vi.fn(async () => ({ delivered: 1, player: 'u1' })),
  };
}

async function makeApp(service: ReturnType<typeof makeService>) {
  const app = Fastify();
  await app.register(jwt, { secret: JWT_SECRET });
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof GatewayError) {
      reply.code(err.status).send({ error: { code: err.code, message: err.message } });
      return;
    }
    reply.code(500).send({ error: { code: 'internal', message: 'internal error' } });
  });
  await registerEditRoutes(app, { hub: new Hub(), jobService: service as unknown as JobService });
  return app;
}

const region = { min: { x: 0, y: 64, z: 0 }, max: { x: 2, y: 66, z: 2 } };

describe('Milestone 5 edit routes', () => {
  it('POST /servers/:id/scan scans a region for any panel user', async () => {
    const service = makeService();
    const app = await makeApp(service);
    const token = app.jwt.sign({ sub: 'u_view', serverId: 'srv-1', permissions: ['view'] });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/servers/srv-1/scan',
      headers: { authorization: `Bearer ${token}` },
      payload: { world: 'world', region },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().scan.origin).toEqual({ x: 0, y: 64, z: 0 });
    expect(service.requestRegionScan).toHaveBeenCalledWith('srv-1', region, null, 'world');
    await app.close();
  });

  it('POST /servers/:id/edit submits a targeted edit with the edit permission', async () => {
    const service = makeService();
    const app = await makeApp(service);
    const token = app.jwt.sign({ sub: 'u_edit', serverId: 'srv-1', permissions: ['edit'] });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/servers/srv-1/edit',
      headers: { authorization: `Bearer ${token}` },
      payload: { prompt: 'add a chimney', region },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ jobId: 'job-1', accepted: true });
    expect(service.submitEdit).toHaveBeenCalledWith(expect.objectContaining({ serverId: 'srv-1', prompt: 'add a chimney' }));
    await app.close();
  });

  it('POST /jobs/:id/undo and /redo require the undo permission', async () => {
    const service = makeService();
    const app = await makeApp(service);
    const undoer = app.jwt.sign({ sub: 'u_undo', serverId: 'srv-1', permissions: ['undo'] });
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/jobs/job-1/undo',
      headers: { authorization: `Bearer ${undoer}` },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ ok: true, delivered: 1 });

    const viewer = app.jwt.sign({ sub: 'u_view', serverId: 'srv-1', permissions: ['view'] });
    const forbidden = await app.inject({
      method: 'POST',
      url: '/api/v1/jobs/job-1/redo',
      headers: { authorization: `Bearer ${viewer}` },
    });
    expect(forbidden.statusCode).toBe(403);

    const anonymous = await app.inject({ method: 'POST', url: '/api/v1/jobs/job-1/undo' });
    expect(anonymous.statusCode).toBe(401);
    await app.close();
  });

  it('rejects a malformed edit body', async () => {
    const service = makeService();
    const app = await makeApp(service);
    const token = app.jwt.sign({ sub: 'u_edit', serverId: 'srv-1', permissions: ['edit'] });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/servers/srv-1/edit',
      headers: { authorization: `Bearer ${token}` },
      payload: { prompt: 'x' },
    });
    expect(res.statusCode).toBe(400);
    await app.close();
  });
});
