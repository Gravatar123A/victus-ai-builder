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
    const regoloConfigured = Boolean(c.regolo?.apiKey);
    return {
      ai: {
        builderModel: c.deepseek.builderModel,
        plannerModel: c.deepseek.plannerModel,
        thinking: c.deepseek.thinking,
        reasoningEffort: c.deepseek.reasoningEffort,
        supportedModels: [
          c.deepseek.builderModel,
          c.deepseek.plannerModel,
          ...(regoloConfigured ? [c.regolo.builderModel, c.regolo.plannerModel] : []),
        ],
      },
      providers: {
        default: 'openrouter',
        available: [
          {
            id: 'openrouter',
            label: 'OpenRouter',
            builderModel: c.deepseek.builderModel,
            plannerModel: c.deepseek.plannerModel,
          },
          ...(regoloConfigured
            ? [
                {
                  id: 'regolo',
                  label: 'Regolo AI',
                  builderModel: c.regolo.builderModel,
                  plannerModel: c.regolo.plannerModel,
                },
              ]
            : []),
        ],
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
      // The DeepSeek base URLs are safe to reveal; the keys never are.
      deepseekBaseUrl: c.deepseek.baseUrl,
      regoloBaseUrl: regoloConfigured ? c.regolo.baseUrl : null,
    };
  });
}
