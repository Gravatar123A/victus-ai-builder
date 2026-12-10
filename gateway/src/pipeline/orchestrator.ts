import type { Logger } from 'pino';
import type { Pricing } from '../config.js';
import { addUsage, emptyUsage, type Usage } from '../ai/types.js';
import { composePlan, hashPrompt } from '../dsl/compose.js';
import { estimateBlocks, type Estimate } from '../dsl/estimate.js';
import { assertValidPlan, validateSchema, validateSemantics } from '../dsl/validate.js';
import { KNOWN_GENERATORS, type BuildOp, type BuildPlan, type Intent, type PlanSpec, type Vec3 } from '../dsl/types.js';
import { estimateCostUsd } from '../quotas/cost.js';
import { failedJob } from '../errors.js';
import { Agents } from './agents.js';
import { runSections } from './sections.js';
import type { EmitFn, PipelineStage } from './events.js';

export interface OrchestratorDeps {
  agents: Agents;
  pricing: Pricing;
  logger?: Logger;
  limits: {
    maxBlocksPerJob: number;
    maxHeight: number;
    worldMinY: number;
    worldMaxY: number;
    sectionConcurrency: number;
    autofixIterations: number;
    adminApprovalAboveBlocks: number;
  };
}

export interface RunBuildInput {
  jobId: string;
  prompt: string;
  anchor: Vec3;
  world: string;
  userId?: string;
  signal?: AbortSignal;
  emit: EmitFn;
  /** Optional live context (existing structures) fed to the planner. */
  context?: string;
}

export interface BuildOutput {
  intent: Intent;
  spec: PlanSpec;
  plan: BuildPlan;
  estimate: Estimate;
  usage: Usage;
  costUsd: number;
  warnings: string[];
  needsApproval: boolean;
}

export interface RunEditInput {
  jobId: string;
  prompt: string;
  region: BuildPlan['bounds'];
  palette: NonNullable<BuildPlan['palette']>;
  features: unknown;
  layerSlices: string;
  userId?: string;
  signal?: AbortSignal;
  emit: EmitFn;
}

export interface EditOutput {
  mode: 'edit';
  ops: BuildOp[];
  targets: string[];
  notes: string[];
  usage: Usage;
  costUsd: number;
}

/**
 * The end-to-end build pipeline: intent router → planner → parallel section builders → compose →
 * validate → estimate. It stops before placement; the job service handles approval, dispatch to the
 * plugin, and the verify/critic loop. Every stage emits a {@link PipelineStage} event.
 */
export class Orchestrator {
  constructor(private readonly deps: OrchestratorDeps) {}

  async runBuild(input: RunBuildInput): Promise<BuildOutput> {
    const { emit } = input;
    let usage = emptyUsage();
    const warnings: string[] = [];

    emit({ type: 'stage', stage: 'routing', status: 'running' });
    const routed = await this.deps.agents.routeIntent(input.prompt, { userId: input.userId, signal: input.signal });
    usage = addUsage(usage, routed.usage);
    const intent = routed.value ?? 'new';
    emit({ type: 'stage', stage: 'routing', status: 'ok', detail: `intent: ${intent}` });

    emit({ type: 'stage', stage: 'planning', status: 'running' });
    const planned = await this.deps.agents.plan(
      input.prompt,
      {
        maxBlocks: this.deps.limits.maxBlocksPerJob,
        maxHeight: this.deps.limits.maxHeight,
        worldMinY: this.deps.limits.worldMinY,
        worldMaxY: this.deps.limits.worldMaxY,
        context: input.context ?? '',
      },
      { userId: input.userId, signal: input.signal },
    );
    usage = addUsage(usage, planned.usage);
    if (!planned.value) {
      throw failedJob('the planner did not return a usable plan');
    }
    const spec = planned.value;
    spec.intent = intent; // trust the router over the planner for routing decisions
    emit({ type: 'stage', stage: 'planning', status: 'ok', detail: spec.name });

    const sectionOps = spec.sections?.length
      ? await runSections(this.deps.agents, spec, {
          concurrency: this.deps.limits.sectionConcurrency,
          emit,
          userId: input.userId,
          signal: input.signal,
          validate: (_id, ops) => validateOpsLoose(ops),
        })
      : { opsBySection: {}, usage: emptyUsage(), failed: [] as { id: string; reason: string }[] };
    usage = addUsage(usage, sectionOps.usage);
    for (const f of sectionOps.failed) {
      warnings.push(`section '${f.id}' failed: ${f.reason}`);
    }

    emit({ type: 'stage', stage: 'validating', status: 'running' });
    const plan = composePlan({
      spec,
      anchor: input.anchor,
      world: input.world,
      sectionOps: sectionOps.opsBySection,
      promptHash: hashPrompt(input.prompt),
    });
    const schemaCheck = validateSchema(plan);
    const semanticCheck = validateSemantics(plan, {
      knownGenerators: new Set(KNOWN_GENERATORS),
      maxBlocks: this.deps.limits.maxBlocksPerJob,
    });
    const allIssues = [...schemaCheck.issues, ...semanticCheck.issues];
    const errors = allIssues.filter((i) => i.severity === 'error');
    if (errors.length) {
      throw failedJob(`plan failed validation (${errors.length} issue(s))`, errors.slice(0, 8));
    }
    emit({ type: 'stage', stage: 'validating', status: 'ok' });

    emit({ type: 'stage', stage: 'estimating', status: 'running' });
    const estimate = estimateBlocks(plan, this.deps.limits.maxBlocksPerJob);
    if (estimate.overCap) {
      throw failedJob(
        `plan is too large: ~${estimate.blocks.toLocaleString()} blocks (cap ${this.deps.limits.maxBlocksPerJob.toLocaleString()})`,
      );
    }
    const costUsd = estimateCostUsd(estimate.blocks, this.deps.pricing);
    emit({
      type: 'stage',
      stage: 'estimating',
      status: 'ok',
      detail: `${estimate.blocks.toLocaleString()} blocks · ~$${costUsd.toFixed(3)}`,
      data: { blocks: estimate.blocks, costUsd },
    });

    const needsApproval =
      this.deps.limits.adminApprovalAboveBlocks > 0 &&
      estimate.blocks >= this.deps.limits.adminApprovalAboveBlocks;

    return { intent, spec, plan, estimate, usage, costUsd, warnings, needsApproval };
  }

  async runEdit(input: RunEditInput): Promise<EditOutput> {
    input.emit({ type: 'stage', stage: 'planning', status: 'running', detail: 'edit mode' });
    const result = await this.deps.agents.edit(
      input.prompt,
      {
        region: input.region!,
        palette: input.palette,
        features: input.features,
        layerSlices: input.layerSlices,
        paletteKeys: input.palette.entries.map((e) => e.id),
      },
      { userId: input.userId, signal: input.signal },
    );
    if (!result.value?.ops?.length) {
      throw failedJob('the editor did not return a usable diff');
    }
    const value = result.value;
    const costUsd = estimateCostUsd(Math.max(32, value.ops.length * 8), this.deps.pricing);
    input.emit({
      type: 'stage',
      stage: 'planning',
      status: 'ok',
      detail: `${value.ops.length} diff op(s)`,
    });
    return {
      mode: 'edit',
      ops: value.ops,
      targets: value.targets ?? [],
      notes: value.notes ?? [],
      usage: result.usage,
      costUsd,
    };
  }
}

/** Lightweight, model-feedback-friendly check of a single section's ops (shape, not semantics). */
function validateOpsLoose(ops: BuildOp[]): string[] {
  const issues: string[] = [];
  if (!Array.isArray(ops)) {
    return ['ops must be an array'];
  }
  ops.forEach((op, i) => {
    if (!op || typeof op !== 'object') {
      issues.push(`op[${i}] is not an object`);
    } else if (typeof op.op !== 'string') {
      issues.push(`op[${i}] is missing the "op" tag`);
    }
  });
  return issues;
}
