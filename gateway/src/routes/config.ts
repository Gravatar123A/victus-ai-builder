import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { KNOWN_GENERATORS } from '../dsl/types.js';
import { requirePanelUser } from '../auth/panelAuth.js';

export interface ConfigRouteDeps {
  config: Config;
}

/**
 * Read-only view of the gateway's effective defaults. The panel shows these and the plugin mirrors
 * the subset it exposes in `config.yml`. No secret is ever included.
 */
export async function registerConfigRoutes(app: FastifyInstance, deps: ConfigRouteDeps): Promise<void> {
  app.get('/api/v1/gateway/config', { preHandler: [requirePanelUser] }, async () => {
    const c = deps.config;
    return {
      ai: {
        builderModel: c.deepseek.builderModel,
        plannerModel: c.deepseek.plannerModel,
        thinking: c.deepseek.thinking,
        reasoningEffort: c.deepseek.reasoningEffort,
        supportedModels: [c.deepseek.builderModel, c.deepseek.plannerModel],
      },
      behaviour: c.behaviour,
      quotas: {
        monthlyTokensPerUser: c.quotas.monthlyTokensPerUser,
        monthlyTokensPerServer: c.quotas.monthlyTokensPerServer,
        monthlyCostUsd: c.quotas.monthlyCostUsd,
        rateLimitRpm: c.quotas.rateLimitRpm,
        maxConcurrentPerServer: c.quotas.maxConcurrentPerServer,
        maxConcurrentGlobal: c.quotas.maxConcurrentGlobal,
      },
      pricing: c.pricing,
      generators: KNOWN_GENERATORS,
      dslVersion: '1.0',
      // The DeepSeek base URL is safe to reveal; the key never is.
      deepseekBaseUrl: c.deepseek.baseUrl,
    };
  });
}
