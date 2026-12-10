import { estimateBlocks } from '../dsl/estimate.js';
import { validateSchema, validateSemantics } from '../dsl/validate.js';
import { KNOWN_GENERATORS } from '../dsl/types.js';
import type { BuildPlan, Section } from '../dsl/types.js';
import type { CheckId, CheckOutcome, EvalPrompt, EvalResult, EvalSummary, RubricScore } from './types.js';

/**
 * The deterministic half of the scoring rubric. Every check is a pure function of the produced plan,
 * so a run is reproducible offline. Weights sum to 100. The subjective half (aesthetics, "did it
 * capture the request") is described in `evals/RUBRIC.md` and graded by a judge, not here.
 */
export const CHECKS: { id: CheckId; label: string; weight: number }[] = [
  { id: 'parsed', label: 'response is valid JSON / a plan object', weight: 10 },
  { id: 'schema', label: 'plan matches the Build DSL JSON Schema', weight: 15 },
  { id: 'semantics', label: 'plan passes the semantic validator', weight: 15 },
  { id: 'intent', label: 'classified intent matches the prompt', weight: 10 },
  { id: 'sections', label: 'plan has sections or inline ops', weight: 10 },
  { id: 'generators', label: 'expected generators are used', weight: 10 },
  { id: 'kinds', label: 'expected section kinds are present', weight: 5 },
  { id: 'passes', label: 'expected passes are enabled', weight: 5 },
  { id: 'palette', label: 'palette entries are well-formed and namespaced', weight: 10 },
  { id: 'footprint', label: 'footprint bounds are present and non-degenerate', weight: 5 },
  { id: 'cost', label: 'estimated block count is within the prompt budget', weight: 5 },
];

const KNOWN = new Set<string>(KNOWN_GENERATORS);

interface PlanView {
  meta?: { intent?: string };
  palette?: { entries?: { id?: unknown; block?: unknown }[] };
  sections?: Section[];
  ops?: unknown[];
  bounds?: { min?: { x?: number; y?: number; z?: number }; max?: { x?: number; y?: number; z?: number } };
}

function usedGenerators(sections: Section[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const s of sections ?? []) {
    if (s.generator) {
      out.add(s.generator);
    }
  }
  return out;
}

function boxVolume(b: PlanView['bounds']): number {
  if (!b?.min || !b?.max) {
    return 0;
  }
  const { min, max } = b;
  const dx = Number(max.x ?? 0) - Number(min.x ?? 0);
  const dy = Number(max.y ?? 0) - Number(min.y ?? 0);
  const dz = Number(max.z ?? 0) - Number(min.z ?? 0);
  if (!Number.isFinite(dx + dy + dz) || dx < 0 || dy < 0 || dz < 0) {
    return 0;
  }
  return (dx + 1) * (dy + 1) * (dz + 1);
}

function paletteWellFormed(palette: PlanView['palette']): { ok: boolean; detail: string } {
  const entries = palette?.entries;
  if (!entries?.length) {
    return { ok: false, detail: 'no palette entries' };
  }
  for (const e of entries) {
    if (typeof e.id !== 'string' || !e.id) {
      return { ok: false, detail: 'palette entry missing id' };
    }
    if (typeof e.block !== 'string' || !e.block.includes(':')) {
      return { ok: false, detail: `palette entry '${e.id}' block must be a namespaced id` };
    }
  }
  return { ok: true, detail: `${entries.length} entries` };
}

/** Score one prompt/result pair against the deterministic rubric. */
export function scoreResult(prompt: EvalPrompt, result: EvalResult | undefined): RubricScore {
  const checks: CheckOutcome[] = [];
  const notes: string[] = [];

  const add = (id: CheckId, passed: boolean, detail?: string): void => {
    const def = CHECKS.find((c) => c.id === id)!;
    checks.push({ id, label: def.label, weight: def.weight, passed, ...(detail ? { detail } : {}) });
  };

  if (!result) {
    // No result at all: every check fails, but keep the score object shape stable.
    for (const c of CHECKS) {
      checks.push({ id: c.id, label: c.label, weight: c.weight, passed: false, detail: 'no result' });
    }
    return finish(prompt, checks, ['no result recorded for this prompt']);
  }

  if (result.error) {
    notes.push(`run error: ${result.error}`);
  }

  const plan = result.plan as PlanView | undefined;
  const parsed = Boolean(plan) && typeof plan === 'object' && !Array.isArray(plan);
  add('parsed', parsed, result.error ? `error: ${result.error}` : parsed ? undefined : 'no plan produced');
  if (!parsed) {
    for (const c of CHECKS.filter((c) => c.id !== 'parsed')) {
      checks.push({ id: c.id, label: c.label, weight: c.weight, passed: false, detail: 'no plan' });
    }
    return finish(prompt, checks, notes);
  }

  const schema = validateSchema(plan);
  add('schema', schema.valid, schema.valid ? undefined : firstIssue(schema.issues));

  const semantic = validateSemantics(plan, { knownGenerators: KNOWN });
  add('semantics', semantic.valid, semantic.valid ? undefined : firstIssue(semantic.issues));

  const intentOk = plan.meta?.intent === prompt.intent;
  add('intent', intentOk, intentOk ? undefined : `got '${plan.meta?.intent ?? 'none'}', expected '${prompt.intent}'`);

  const sections = plan.sections ?? [];
  add('sections', sections.length > 0 || (plan.ops?.length ?? 0) > 0, `${sections.length} sections, ${plan.ops?.length ?? 0} inline ops`);

  const used = usedGenerators(sections);
  const wantGenerators = prompt.expect.generators ?? [];
  const missingGenerators = wantGenerators.filter((g) => !used.has(g));
  add('generators', missingGenerators.length === 0, missingGenerators.length ? `missing: ${missingGenerators.join(', ')}` : `used: ${[...used].join(', ') || 'none'}`);

  const kinds = new Set(sections.map((s) => s.kind).filter(Boolean));
  const wantKinds = prompt.expect.kinds ?? [];
  const missingKinds = wantKinds.filter((k) => !kinds.has(k));
  add('kinds', missingKinds.length === 0, missingKinds.length ? `missing kinds: ${missingKinds.join(', ')}` : undefined);

  const passes = (plan as BuildPlan).passes ?? {};
  const wantPasses = prompt.expect.passes ?? [];
  const missingPasses = wantPasses.filter((p) => passes[p] !== true);
  add('passes', missingPasses.length === 0, missingPasses.length ? `not enabled: ${missingPasses.join(', ')}` : undefined);

  const palette = paletteWellFormed(plan.palette);
  add('palette', palette.ok, palette.detail);

  const volume = boxVolume(plan.bounds);
  add('footprint', volume > 0, volume > 0 ? `${volume} bounding blocks` : 'bounds missing or degenerate');

  if (typeof prompt.expect.maxBlocks === 'number') {
    const estimate = estimateBlocks(plan as BuildPlan).blocks;
    const ok = estimate <= prompt.expect.maxBlocks;
    add('cost', ok, `${estimate} est. blocks vs budget ${prompt.expect.maxBlocks}`);
  } else {
    add('cost', true, 'no budget set');
  }

  return finish(prompt, checks, notes);
}

function firstIssue(issues: { path: string; message: string; severity?: string }[]): string {
  const i = issues.find((x) => x.severity !== 'warning') ?? issues[0];
  return i ? i.message : 'invalid';
}

function finish(prompt: EvalPrompt, checks: CheckOutcome[], notes: string[]): RubricScore {
  const points = checks.reduce((sum, c) => sum + (c.passed ? c.weight : 0), 0);
  const total = checks.reduce((sum, c) => sum + c.weight, 0);
  return {
    id: prompt.id,
    category: prompt.category,
    points,
    total,
    score: total ? Math.round((points / total) * 1000) / 10 : 0,
    checks,
    notes,
  };
}

/** Aggregate per-prompt scores into the summary shown in a scorecard. */
export function summarize(prompts: EvalPrompt[], results: EvalResult[]): EvalSummary {
  const byId = new Map(results.map((r) => [r.id, r]));
  const missing = prompts.filter((p) => !byId.has(p.id)).map((p) => p.id);
  const scored = prompts.filter((p) => byId.has(p.id)).map((p) => scoreResult(p, byId.get(p.id)));

  const byCategory: EvalSummary['byCategory'] = {};
  for (const s of scored) {
    const bucket = (byCategory[s.category] ??= { n: 0, score: 0 });
    bucket.n += 1;
    bucket.score += s.score;
  }
  for (const key of Object.keys(byCategory)) {
    byCategory[key]!.score = round1(byCategory[key]!.score / byCategory[key]!.n);
  }

  const byCheck: EvalSummary['byCheck'] = {};
  for (const s of scored) {
    for (const c of s.checks) {
      const bucket = (byCheck[c.id] ??= { n: 0, passed: 0 });
      bucket.n += 1;
      if (c.passed) {
        bucket.passed += 1;
      }
    }
  }

  const score = scored.length ? round1(scored.reduce((sum, s) => sum + s.score, 0) / scored.length) : 0;
  return { evaluated: scored.length, total: prompts.length, missing, score, byCategory, byCheck, results: scored };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Short human/CI-friendly pass/fail verdict for a summary. */
export function verdict(summary: EvalSummary, minScore = 80, requireComplete = false): 'pass' | 'fail' {
  if (summary.score < minScore) {
    return 'fail';
  }
  if (requireComplete && summary.missing.length > 0) {
    return 'fail';
  }
  return 'pass';
}
