import type { FastifyInstance } from 'fastify';
import { query } from '../store/pg.js';
import { getRedis } from '../store/redis.js';
import type { Hub } from '../ws/hub.js';

export interface HealthDeps {
  hub: Hub;
  startedAt: number;
}

/** Liveness + readiness + a small status surface for the panel's "is the gateway up" indicator. */
export async function registerHealthRoutes(app: FastifyInstance, deps: HealthDeps): Promise<void> {
  app.get('/healthz', async () => ({ status: 'ok', uptimeSeconds: Math.floor((Date.now() - deps.startedAt) / 1000) }));

  app.get('/readyz', async (_req, reply) => {
    const checks: Record<string, boolean> = { database: false, redis: false };
    try {
      await query('SELECT 1');
      checks.database = true;
    } catch {
      checks.database = false;
    }
    try {
      await getRedis().ping();
      checks.redis = true;
    } catch {
      checks.redis = false;
    }
    const ready = checks.database && checks.redis;
    reply.code(ready ? 200 : 503);
    return { ready, checks, connectedServers: deps.hub.connectedServers() };
  });
}
