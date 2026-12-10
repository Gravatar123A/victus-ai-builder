import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { loadEvalResults, loadEvalSet, findEvalsDir } from '../src/evals/set.js';
import { CHECKS, scoreResult, summarize, verdict } from '../src/evals/rubric.js';
import type { EvalPrompt } from '../src/evals/types.js';

/**
 * The eval set + rubric, exercised entirely offline. This is the "eval set" slice of Milestone 6:
 * it proves the 30-prompt set is well-formed and that the deterministic scorer fails plans that
 * violate the contract, using a hand-authored fixture as the sample model output.
 */
const evalDir = findEvalsDir();
const prompts = loadEvalSet(evalDir);
const results = loadEvalResults(resolve(evalDir, 'fixtures', 'results.example.jsonl'));

describe('eval set', () => {
  it('has exactly 30 unique, well-formed prompts', () => {
    expect(prompts).toHaveLength(30);
    expect(new Set(prompts.map((p) => p.id)).size).toBe(30);
    for (const p of prompts) {
      expect(p.prompt.length).toBeGreaterThan(10);
      expect(['easy', 'medium', 'hard']).toContain(p.difficulty);
      expect(p.tags.length).toBeGreaterThan(0);
    }
  });

  it('covers build, edit and every intent family', () => {
    const categories = new Set(prompts.map((p) => p.category));
    for (const c of ['build', 'edit', 'terraform', 'continue', 'repair', 'delete', 'decorate']) {
      expect(categories.has(c as EvalPrompt['category'])).toBe(true);
    }
    const intents = new Set(prompts.map((p) => p.intent));
    for (const i of ['new', 'modify', 'expand', 'repair', 'delete', 'decorate', 'terraform', 'replace']) {
      expect(intents.has(i as EvalPrompt['intent'])).toBe(true);
    }
  });

  it('gives every region-scoped prompt a bounding box', () => {
    for (const p of prompts.filter((p) => p.category !== 'build')) {
      expect(p.region, `${p.id} needs a region`).toBeTruthy();
      expect(p.region!.min.x).toBeLessThan(p.region!.max.x);
      expect(p.region!.min.y).toBeLessThan(p.region!.max.y);
    }
  });
});

describe('rubric', () => {
  it('weights sum to 100 and check ids are unique', () => {
    expect(CHECKS.reduce((s, c) => s + c.weight, 0)).toBe(100);
    expect(new Set(CHECKS.map((c) => c.id)).size).toBe(CHECKS.length);
  });

  it('scores a perfect plan at 100', () => {
    const cottage = prompts.find((p) => p.id === 'build-cottage')!;
    const result = results.find((r) => r.id === 'build-cottage')!;
    const score = scoreResult(cottage, result);
    expect(score.score).toBe(100);
    expect(score.checks.every((c) => c.passed)).toBe(true);
  });

  it('fails the broken plan on intent, semantics and generators', () => {
    const repair = prompts.find((p) => p.id === 'repair-wall-gap')!;
    const result = results.find((r) => r.id === 'repair-wall-gap')!;
    const score = scoreResult(repair, result);
    const failed = score.checks.filter((c) => !c.passed).map((c) => c.id).sort();
    expect(failed).toEqual(['generators', 'intent', 'semantics']);
    expect(score.score).toBe(65);
  });

  it('fails every check when a prompt has no result', () => {
    const anyPrompt = prompts[0]!;
    const score = scoreResult(anyPrompt, undefined);
    expect(score.checks.every((c) => !c.passed)).toBe(true);
    expect(score.score).toBe(0);
  });

  it('aggregates the fixture into a passing summary with the expected gaps', () => {
    const summary = summarize(prompts, results);
    expect(summary.evaluated).toBe(results.length);
    expect(summary.total).toBe(30);
    expect(summary.missing).toHaveLength(30 - results.length);
    expect(summary.score).toBeGreaterThanOrEqual(80);
    expect(summary.byCategory.build!.n).toBeGreaterThan(0);
    expect(verdict(summary, 80)).toBe('pass');
    expect(verdict(summary, 80, true)).toBe('fail'); // fixture is intentionally partial
  });
});
