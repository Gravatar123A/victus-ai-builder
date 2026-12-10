import { query, withTransaction } from '../store/pg.js';
import type { Usage } from '../ai/types.js';

export type Scope = 'user' | 'server';

export interface UsageRow {
  scope: Scope;
  scopeId: string;
  period: string;
  tokensIn: number;
  tokensOut: number;
  cacheHitTokens: number;
  costUsd: number;
  jobs: number;
}

export function periodOf(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/** Atomically add a completed job's usage to both the user and the server roll-ups. */
export async function recordUsage(entry: {
  userId?: string | null;
  serverId: string;
  usage: Usage;
  costUsd: number;
  period?: string;
}): Promise<void> {
  const period = entry.period ?? periodOf();
  const scopes: { scope: Scope; id: string }[] = [{ scope: 'server', id: entry.serverId }];
  if (entry.userId) {
    scopes.push({ scope: 'user', id: entry.userId });
  }
  await withTransaction(async (client) => {
    for (const s of scopes) {
      await client.query(
        `INSERT INTO usage (scope, scope_id, period, tokens_in, tokens_out, cache_hit_tokens, cost_usd, jobs, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, now())
         ON CONFLICT (scope, scope_id, period) DO UPDATE SET
           tokens_in = usage.tokens_in + EXCLUDED.tokens_in,
           tokens_out = usage.tokens_out + EXCLUDED.tokens_out,
           cache_hit_tokens = usage.cache_hit_tokens + EXCLUDED.cache_hit_tokens,
           cost_usd = usage.cost_usd + EXCLUDED.cost_usd,
           jobs = usage.jobs + 1,
           updated_at = now()`,
        [s.scope, s.id, period, entry.usage.totalTokens, entry.usage.completionTokens, entry.usage.cacheHitTokens, entry.costUsd],
      );
    }
  });
}

export async function getUsage(scope: Scope, scopeId: string, period = periodOf()): Promise<UsageRow | null> {
  const res = await query<UsageRow>(
    `SELECT scope, scope_id AS "scopeId", period, tokens_in AS "tokensIn", tokens_out AS "tokensOut",
            cache_hit_tokens AS "cacheHitTokens", cost_usd::float8 AS "costUsd", jobs
     FROM usage WHERE scope = $1 AND scope_id = $2 AND period = $3`,
    [scope, scopeId, period],
  );
  return res.rows[0] ?? null;
}

export interface QuotaCheckInput {
  userId?: string | null;
  serverId: string;
  monthlyTokensPerUser: number;
  monthlyTokensPerServer: number;
  monthlyCostUsd: number;
  /** Tokens already counted for this request's plan (usually 0 — checked before running). */
  reservedTokens?: number;
  reservedCostUsd?: number;
}

export interface QuotaDecision {
  allowed: boolean;
  reason?: string;
  userTokens?: number;
  serverTokens?: number;
  monthCostUsd?: number;
}

/**
 * Enforcement point before a job is allowed to run. `0` limits mean "unlimited". Reads the current
 * month's roll-ups; the reserved amount covers a job already holding a slot.
 */
export async function checkQuota(input: QuotaCheckInput): Promise<QuotaDecision> {
  const period = periodOf();
  const reservedTokens = input.reservedTokens ?? 0;
  const reservedCost = input.reservedCostUsd ?? 0;

  const server = await getUsage('server', input.serverId, period);
  const serverTokens = (server?.tokensIn ?? 0) + reservedTokens;
  const monthCost = (server?.costUsd ?? 0) + reservedCost;

  if (input.monthlyCostUsd > 0 && monthCost >= input.monthlyCostUsd) {
    return {
      allowed: false,
      reason: `monthly cost cap reached ($${monthCost.toFixed(2)} / $${input.monthlyCostUsd})`,
      serverTokens,
      monthCostUsd: monthCost,
    };
  }
  if (input.monthlyTokensPerServer > 0 && serverTokens >= input.monthlyTokensPerServer) {
    return {
      allowed: false,
      reason: `server monthly token budget reached (${serverTokens} / ${input.monthlyTokensPerServer})`,
      serverTokens,
      monthCostUsd: monthCost,
    };
  }

  if (input.userId && input.monthlyTokensPerUser > 0) {
    const user = await getUsage('user', input.userId, period);
    const userTokens = (user?.tokensIn ?? 0) + reservedTokens;
    if (userTokens >= input.monthlyTokensPerUser) {
      return {
        allowed: false,
        reason: `your monthly token budget is exhausted (${userTokens} / ${input.monthlyTokensPerUser})`,
        userTokens,
        serverTokens,
        monthCostUsd: monthCost,
      };
    }
    return { allowed: true, userTokens, serverTokens, monthCostUsd: monthCost };
  }

  return { allowed: true, serverTokens, monthCostUsd: monthCost };
}
