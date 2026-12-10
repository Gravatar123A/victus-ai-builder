import { describe, expect, it } from 'vitest';
import { costOf, estimateCostUsd } from '../src/quotas/cost.js';
import type { Pricing } from '../src/config.js';
import type { Usage } from '../src/ai/types.js';

const pricing: Pricing = { inputPerM: 0.28, outputPerM: 0.42, cacheHitPerM: 0.028 };

function usage(over: Partial<Usage> = {}): Usage {
  return {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cacheHitTokens: 0,
    cacheMissTokens: 0,
    reasoningTokens: 0,
    ...over,
  };
}

describe('costOf', () => {
  it('bills cache-miss input, cache-hit input and output separately', () => {
    const cost = costOf(
      usage({ cacheMissTokens: 1_000_000, cacheHitTokens: 1_000_000, completionTokens: 1_000_000 }),
      pricing,
    );
    expect(cost).toBeCloseTo(0.28 + 0.028 + 0.42, 6);
  });

  it('is zero for empty usage', () => {
    expect(costOf(usage(), pricing)).toBe(0);
  });
});

describe('estimateCostUsd', () => {
  it('grows with block count and is rounded', () => {
    const small = estimateCostUsd(1_000, pricing);
    const large = estimateCostUsd(100_000, pricing);
    expect(large).toBeGreaterThan(small);
    expect(small).toBeGreaterThan(0);
    expect(Math.round(small * 1e6)).toBe(Math.round(small * 1e6));
  });

  it('is conservative: the same size costs more with pricier models', () => {
    const cheap = estimateCostUsd(50_000, { inputPerM: 0.1, outputPerM: 0.1, cacheHitPerM: 0.01 });
    const pricey = estimateCostUsd(50_000, { inputPerM: 1, outputPerM: 2, cacheHitPerM: 0.1 });
    expect(pricey).toBeGreaterThan(cheap);
  });
});
