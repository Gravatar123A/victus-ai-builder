import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import websocket from '@fastify/websocket';
import type { Config } from './config.js';
import { logger } from './logger.js';
import { DeepSeekClient } from './ai/deepseek.js';
import type { AiClient } from './ai/client.js';
import { PromptLibrary } from './ai/prompts.js';
import { Agents } from './pipeline/agents.js';
import { Orchestrator } from './pipeline/orchestrator.js';
import { Hub } from './ws/hub.js';
import { JobService } from './jobs/service.js';
import { registerServerSocket } from './ws/serverSocket.js';
import { registerPanelSocket } from './ws/panelSocket.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerServerRoutes } from './routes/servers.js';
import { registerJobRoutes } from './routes/jobs.js';
import { registerEditRoutes } from './routes/edits.js';
import { registerLibraryRoutes } from './routes/library.js';
import { registerUsageRoutes } from './routes/usage.js';
import { registerConfigRoutes } from './routes/config.js';
import { GatewayError } from './errors.js';

export interface BuildAppOptions {
  config: Config;
  /** Inject a fake AI client in tests. */
  ai?: AiClient;
}

export interface ProviderRuntime {
  agents: Agents;
  orchestrator: Orchestrator;
}

export interface AppBundle {
  app: FastifyInstance;
  hub: Hub;
  jobService: JobService;
  orchestrator: Orchestrator;
  agents: Agents;
  providers: Record<string, ProviderRuntime>;
}

/** Wire the whole gateway: plugins, services, sockets and routes. */
export async function buildApp(options: BuildAppOptions): Promise<AppBundle> {
  const { config } = options;
  const startedAt = Date.now();

  const app = Fastify({
    // pino's Logger is structurally a Fastify logger but carries extra generics; the cast keeps the
    // instance's default `FastifyInstance` type so route modules accept it.
    loggerInstance: logger as unknown as FastifyBaseLogger,
    bodyLimit: 5 * 1024 * 1024,
    trustProxy: true,
  });

  await app.register(cors, {
    origin: config.corsOrigins.length ? config.corsOrigins : true,
    credentials: true,
  });
  await app.register(jwt, { secret: config.secrets.panelJwt });
  await app.register(websocket);

  const ai =
    options.ai ??
    new DeepSeekClient({
      apiKey: config.deepseek.apiKey,
      baseUrl: config.deepseek.baseUrl,
      logger,
    });
  const prompts = new PromptLibrary(PromptLibrary.defaultDir());
  const limits = {
    maxBlocksPerJob: config.behaviour.maxBlocksPerJob,
    maxHeight: 384,
    worldMinY: -64,
    worldMaxY: 320,
    sectionConcurrency: 4,
    autofixIterations: config.behaviour.autofixIterations,
    adminApprovalAboveBlocks: config.behaviour.adminApprovalAboveBlocks,
  };
  const runtimeFor = (client: AiClient, models: { builder: string; planner: string }): ProviderRuntime => {
    const runtimeAgents = new Agents({ ai: client, prompts, models, logger });
    const runtimeOrchestrator = new Orchestrator({ agents: runtimeAgents, pricing: config.pricing, logger, limits });
    return { agents: runtimeAgents, orchestrator: runtimeOrchestrator };
  };
  const openrouter = runtimeFor(ai, { builder: config.deepseek.builderModel, planner: config.deepseek.plannerModel });
  const providers: Record<string, ProviderRuntime> = { openrouter };
  if (config.regolo?.apiKey) {
    providers.regolo = runtimeFor(
      new DeepSeekClient({ apiKey: config.regolo.apiKey, baseUrl: config.regolo.baseUrl, logger }),
      { builder: config.regolo.builderModel, planner: config.regolo.plannerModel },
    );
  }
  const agents = openrouter.agents;
  const orchestrator = openrouter.orchestrator;
  const hub = new Hub(logger);
  const jobService = new JobService({ config, orchestrator, agents, providers, hub, logger });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof GatewayError) {
      reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
      return;
    }
    if ((err as { statusCode?: number }).statusCode === 401) {
      reply.code(401).send({ error: { code: 'unauthorized', message: 'unauthorized' } });
      return;
    }
    if ((err as { statusCode?: number }).statusCode === 429) {
      reply.code(429).send({ error: { code: 'rate_limited', message: 'rate limit exceeded' } });
      return;
    }
    logger.error({ err }, 'unhandled request error');
    reply.code(500).send({ error: { code: 'internal', message: 'internal error' } });
  });

  await registerHealthRoutes(app, { hub, startedAt });
  await registerServerRoutes(app, { config, hub });
  await registerJobRoutes(app, { hub, jobService });
  await registerEditRoutes(app, { hub, jobService });
  await registerLibraryRoutes(app);
  await registerUsageRoutes(app, { config });
  await registerConfigRoutes(app, { config });
  await registerServerSocket(app, { hub, jobService });
  await registerPanelSocket(app, { hub, panelJwtSecret: config.secrets.panelJwt });

  return { app, hub, jobService, orchestrator, agents, providers };
}
