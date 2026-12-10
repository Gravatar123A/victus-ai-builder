import type { Pricing } from '../config.js';
import type { Usage } from '../ai/types.js';

/** USD cost of one model call, billed on cache-miss input + cache-hit input + output separately. */
export function costOf(usage: Usage, pricing: Pricing): number {
  const input = (usage.cacheMissTokens / 1_000_000) * pricing.inputPerM;
  const cacheHit = (usage.cacheHitTokens / 1_000_000) * pricing.cacheHitPerM;
  const output = (usage.completionTokens / 1_000_000) * pricing.outputPerM;
  return round6(input + cacheHit + output);
}

/**
 * Pre-run cost estimate. Tokens are not known yet, so we estimate from the block count and the
 * average ops-per-block ratio observed for builds this size. Deliberately conservative (rounds up).
 */
export function estimateCostUsd(
  blocks: number,
  pricing: Pricing,
  opts: { avgTokensPerBlock?: number; outputRatio?: number } = {},
): number {
  const tokensPerBlock = opts.avgTokensPerBlock ?? 0.6;
  const outputRatio = opts.outputRatio ?? 0.5;
  const inputTokens = Math.ceil(blocks * tokensPerBlock) + 8_000; // prompt overhead
  const outputTokens = Math.ceil(inputTokens * outputRatio);
  const input = (inputTokens / 1_000_000) * pricing.inputPerM;
  const output = (outputTokens / 1_000_000) * pricing.outputPerM;
  return round6(input + output);
}

function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}
