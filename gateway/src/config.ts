import { z } from 'zod';

/**
 * Environment-backed configuration. Parsed once at boot; an invalid environment fails fast with a
 * readable message rather than surfacing as a confusing runtime error later.
 */
const EnvSchema = z.object({
  DEEPSEEK_API_KEY: z.string().min(1, 'DEEPSEEK_API_KEY is required'),
  DEEPSEEK_BASE_URL: z.string().url().default('https://api.deepseek.com'),
  DEEPSEEK_BUILDER_MODEL: z.string().default('deepseek-flash'),
  DEEPSEEK_PLANNER_MODEL: z.string().default('deepseek-v4-pro'),
  DEEPSEEK_THINKING: z.enum(['auto', 'enabled', 'disabled']).default('auto'),
  DEEPSEEK_REASONING_EFFORT: z.enum(['low', 'high', 'max']).default('high'),

  // Optional second DeepSeek provider (Regolo). When REGOLO_API_KEY is set, users can pick it
  // per job as a fallback for OpenRouter.
  REGOLO_API_KEY: z.string().optional(),
  REGOLO_BASE_URL: z.string().url().default('https://api.regolo.ai/v1'),
  REGOLO_BUILDER_MODEL: z.string().default('deepseek-v4.1-flash'),
  REGOLO_PLANNER_MODEL: z.string().default('deepseek-v4.1-flash'),

  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),

  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(8080),
  CORS_ORIGINS: z.string().default(''),
  PANEL_SHARED_SECRET: z.string().min(1),
  PANEL_JWT_SECRET: z.string().min(1),

  QUOTA_MONTHLY_TOKENS_PER_USER: z.coerce.number().int().nonnegative().default(0),
  QUOTA_MONTHLY_TOKENS_PER_SERVER: z.coerce.number().int().nonnegative().default(0),
  QUOTA_MONTHLY_COST_USD: z.coerce.number().nonnegative().default(0),
  RATE_LIMIT_RPM: z.coerce.number().int().positive().default(60),
  MAX_CONCURRENT_PER_SERVER: z.coerce.number().int().positive().default(1),
  MAX_CONCURRENT_GLOBAL: z.coerce.number().int().positive().default(8),

  ADMIN_APPROVAL_ABOVE_BLOCKS: z.coerce.number().int().nonnegative().default(250_000),
  MAX_BLOCKS_PER_JOB: z.coerce.number().int().positive().default(2_000_000),
  AUTOFIX_ITERATIONS: z.coerce.number().int().nonnegative().default(2),
  REGION_SCAN_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),

  PRICE_INPUT_PER_M_USD: z.coerce.number().nonnegative().default(0.28),
  PRICE_OUTPUT_PER_M_USD: z.coerce.number().nonnegative().default(0.42),
  PRICE_CACHE_HIT_PER_M_USD: z.coerce.number().nonnegative().default(0.028),
  LOG_LEVEL: z.string().default('info'),
});

export type Config = ReturnType<typeof buildConfig>;

export interface Pricing {
  inputPerM: number;
  outputPerM: number;
  cacheHitPerM: number;
}

function buildConfig(env: NodeJS.ProcessEnv) {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid gateway environment:\n${issues}`);
  }
  const e = parsed.data;
  const pricing: Pricing = {
    inputPerM: e.PRICE_INPUT_PER_M_USD,
    outputPerM: e.PRICE_OUTPUT_PER_M_USD,
    cacheHitPerM: e.PRICE_CACHE_HIT_PER_M_USD,
  };
  return {
    deepseek: {
      apiKey: e.DEEPSEEK_API_KEY,
      baseUrl: e.DEEPSEEK_BASE_URL.replace(/\/+$/, ''),
      builderModel: e.DEEPSEEK_BUILDER_MODEL,
      plannerModel: e.DEEPSEEK_PLANNER_MODEL,
      thinking: e.DEEPSEEK_THINKING,
      reasoningEffort: e.DEEPSEEK_REASONING_EFFORT,
    },
    regolo: {
      apiKey: (e.REGOLO_API_KEY ?? '').trim(),
      baseUrl: e.REGOLO_BASE_URL.replace(/\/+$/, ''),
      builderModel: e.REGOLO_BUILDER_MODEL,
      plannerModel: e.REGOLO_PLANNER_MODEL,
    },
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    http: { host: e.HOST, port: e.PORT },
    corsOrigins: e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    secrets: { panelShared: e.PANEL_SHARED_SECRET, panelJwt: e.PANEL_JWT_SECRET },
    quotas: {
      monthlyTokensPerUser: e.QUOTA_MONTHLY_TOKENS_PER_USER,
      monthlyTokensPerServer: e.QUOTA_MONTHLY_TOKENS_PER_SERVER,
      monthlyCostUsd: e.QUOTA_MONTHLY_COST_USD,
      rateLimitRpm: e.RATE_LIMIT_RPM,
      maxConcurrentPerServer: e.MAX_CONCURRENT_PER_SERVER,
      maxConcurrentGlobal: e.MAX_CONCURRENT_GLOBAL,
    },
    behaviour: {
      adminApprovalAboveBlocks: e.ADMIN_APPROVAL_ABOVE_BLOCKS,
      maxBlocksPerJob: e.MAX_BLOCKS_PER_JOB,
      autofixIterations: e.AUTOFIX_ITERATIONS,
      regionScanTimeoutMs: e.REGION_SCAN_TIMEOUT_MS,
    },
    pricing,
    logLevel: e.LOG_LEVEL,
  } as const;
}

let cached: Config | undefined;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (!cached) {
    cached = buildConfig(env);
  }
  return cached;
}

/** Test helper: parse a fresh config without touching the process-wide cache. */
export function parseConfig(env: NodeJS.ProcessEnv) {
  return buildConfig(env);
}

export function resetConfigCache(): void {
  cached = undefined;
}
