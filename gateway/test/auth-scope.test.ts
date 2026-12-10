import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import { describe, expect, it, vi } from 'vitest';
import { requirePanelUser, type PanelClaims } from '../src/auth/panelAuth.js';
import { GatewayError } from '../src/errors.js';

vi.mock('../src/store/repositories.js', () => ({
  getJob: vi.fn(async (id: string) => ({ serverId: id === 'own-job' ? 'minecraft' : 'other' })),
  getLibraryEntry: vi.fn(async (id: string) => ({ serverId: id === 'own-entry' ? 'minecraft' : 'other' })),
}));

async function check(path: string, claims: PanelClaims) {
  const app = Fastify();
  await app.register(jwt, { secret: 'test' });
  app.setErrorHandler((err, _req, reply) => reply.code(err instanceof GatewayError ? err.status : 500).send({ error: err.message }));
  for (const url of ['/api/v1/servers/:id', '/api/v1/jobs/:jobId', '/api/v1/library/:entryId', '/api/v1/users/:userId']) {
    app.get(url, { preHandler: requirePanelUser }, async () => ({ ok: true }));
  }
  const res = await app.inject({ url: path, headers: { authorization: `Bearer ${app.jwt.sign(claims)}` } });
  await app.close();
  return res.statusCode;
}

describe('server-scoped panel sessions', () => {
  const user: PanelClaims = { sub: 'u1', serverId: 'minecraft', permissions: ['admin'] };
  it.each(['/api/v1/servers/minecraft', '/api/v1/jobs/own-job', '/api/v1/library/own-entry', '/api/v1/users/u1'])(
    'allows the authorized resource %s', async (path) => expect(await check(path, user)).toBe(200),
  );
  it.each(['/api/v1/servers/other', '/api/v1/jobs/foreign-job', '/api/v1/library/foreign-entry', '/api/v1/users/u2'])(
    'rejects another tenant resource %s', async (path) => expect(await check(path, user)).toBe(403),
  );
  it('keeps browser admin sessions within their server scope', async () => {
    expect(await check('/api/v1/servers/other', { ...user, isRootAdmin: true })).toBe(403);
  });
  it('rejects old unscoped customer tokens while permitting the panel service identity', async () => {
    expect(await check('/api/v1/servers/other', { sub: 'u1', permissions: ['admin'] })).toBe(403);
    expect(await check('/api/v1/servers/other', { sub: 'panel-service', isRootAdmin: true })).toBe(200);
  });
});
