import type { Intent, Vec3 } from '../dsl/types.js';

/** The eval-set taxonomy. `build` and `edit` cover the pipeline's two entry points; the rest are intents. */
export type EvalCategory =
  | 'build'
  | 'edit'
  | 'terraform'
  | 'continue'
  | 'repair'
  | 'delete'
  | 'decorate';

export type EvalDifficulty = 'easy' | 'medium' | 'hard';

export interface EvalRegion {
  min: Vec3;
  max: Vec3;
}

/** Machine-checkable expectations for one prompt. Every field is optional; absent = not checked. */
export interface EvalExpect {
  generators?: string[];
  kinds?: string[];
  passes?: ('lighting' | 'interior' | 'terrainBlend' | 'weathering')[];
  /** Blocks the plan's own estimate must not exceed. */
  maxBlocks?: number;
}

export interface EvalPrompt {
  id: string;
  category: EvalCategory;
  intent: Intent;
  difficulty: EvalDifficulty;
  tags: string[];
  prompt: string;
  expect: EvalExpect;
  /** Present for edit/terraform prompts: the box the request acts on. */
  region?: EvalRegion | null;
}

/** One line of a results file: the plan a run produced for a prompt, or the error it hit. */
export interface EvalResult {
  id: string;
  plan?: unknown;
  error?: string;
  usage?: {
    cacheMissTokens?: number;
    cacheHitTokens?: number;
    completionTokens?: number;
    ms?: number;
  };
}

export type CheckId =
  | 'parsed'
  | 'schema'
  | 'semantics'
  | 'intent'
  | 'sections'
  | 'generators'
  | 'kinds'
  | 'passes'
  | 'palette'
  | 'footprint'
  | 'cost';

export interface CheckOutcome {
  id: CheckId;
  label: string;
  weight: number;
  passed: boolean;
  detail?: string;
}

export interface RubricScore {
  id: string;
  category: EvalCategory;
  /** Sum of weights of passed checks. */
  points: number;
  /** Sum of all check weights (100 by construction). */
  total: number;
  /** points / total × 100. */
  score: number;
  checks: CheckOutcome[];
  notes: string[];
}

export interface EvalSummary {
  evaluated: number;
  total: number;
  missing: string[];
  /** Mean rubric score across evaluated prompts (0–100). */
  score: number;
  byCategory: Record<string, { n: number; score: number }>;
  byCheck: Record<string, { n: number; passed: number }>;
  results: RubricScore[];
}
