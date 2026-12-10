import type { FastifyInstance } from 'fastify';
import { requirePanelUser } from '../auth/panelAuth.js';
import { getUsage, periodOf } from '../quotas/usage.js';
import { concurrencySnapshot } from '../quotas/limiter.js';
import type { Config } from '../config.js';

export interface UsageRouteDeps {
  config: Config;
}

/** Token/cost usage and live capacity, for the panel's quota dashboard. */
export async function registerUsageRoutes(app: FastifyInstance, deps: UsageRouteDeps): Promise<void> {
  const view = { preHandler: [requirePanelUser] };

  app.get('/api/v1/servers/:id/usage', view, async (req) => {
    const { id } = req.params as { id: string };
    const period = (req.query as Record<string, unknown>).period as string | undefined ?? periodOf();
    const server = await getUsage('server', id, period);
    const concurrency = await concurrencySnapshot(id);
    return {
      period,
      server: server ?? { tokensIn: 0, tokensOut: 0, cacheHitTokens: 0, costUsd: 0, jobs: 0 },
      concurrency,
      limits: {
        monthlyTokensPerServer: deps.config.quotas.monthlyTokensPerServer,
        monthlyTokensPerUser: deps.config.quotas.monthlyTokensPerUser,
        monthlyCostUsd: deps.config.quotas.monthlyCostUsd,
        maxConcurrentPerServer: deps.config.quotas.maxConcurrentPerServer,
        maxConcurrentGlobal: deps.config.quotas.maxConcurrentGlobal,
        rateLimitRpm: deps.config.quotas.rateLimitRpm,
      },
    };
  });

  app.get('/api/v1/users/:userId/usage', view, async (req) => {
    const { userId } = req.params as { userId: string };
    const period = (req.query as Record<string, unknown>).period as string | undefined ?? periodOf();
    const user = await getUsage('user', userId, period);
    return {
      period,
      user: user ?? { tokensIn: 0, tokensOut: 0, cacheHitTokens: 0, costUsd: 0, jobs: 0 },
      limit: deps.config.quotas.monthlyTokensPerUser,
    };
  });
}
