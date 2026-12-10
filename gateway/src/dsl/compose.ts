import { createHash } from 'node:crypto';
import type { BuildOp, BuildPlan, PlanSpec, Section, Vec3 } from './types.js';

export interface ComposeInput {
  spec: PlanSpec;
  anchor: Vec3;
  world?: string;
  rotation?: 0 | 90 | 180 | 270;
  mirror?: 'none' | 'x' | 'z';
  /** Per-section ops produced by the (parallel) section builders, keyed by section id. */
  sectionOps?: Record<string, BuildOp[]>;
  /** Inline ops for small builds that need no sectioning. */
  ops?: BuildOp[];
  promptHash?: string;
  now?: Date;
}

/**
 * Turn a {@link PlanSpec} (plus the section builders' ops) into a complete, schema-valid
 * {@link BuildPlan}. This is the single place the DSL envelope is assembled, so the plugin and the
 * gateway agree on structure.
 */
export function composePlan(input: ComposeInput): BuildPlan {
  const { spec } = input;
  const createdAt = (input.now ?? new Date()).toISOString();

  const sections: Section[] | undefined = spec.sections?.map((section) => {
    const ops = input.sectionOps?.[section.id];
    return {
      ...section,
      ...(ops && ops.length ? { ops } : {}),
    };
  });

  const plan: BuildPlan = {
    dsl: 'victus-build-dsl',
    version: '1.0',
    meta: {
      name: spec.name,
      ...(spec.summary ? { description: spec.summary } : {}),
      ...(spec.style ? { style: spec.style } : {}),
      author: 'victus-ai-builder',
      createdAt,
      intent: spec.intent,
      ...(input.promptHash ? { promptHash: input.promptHash } : {}),
    },
    ...(input.world ? { world: input.world } : {}),
    anchor: input.anchor,
    ...(input.rotation ? { rotation: input.rotation } : {}),
    ...(input.mirror ? { mirror: input.mirror } : {}),
    ...(spec.footprint ? { bounds: spec.footprint } : {}),
    ...(spec.palette ? { palette: spec.palette } : {}),
    ...(spec.styleBible ? { styleBible: spec.styleBible } : {}),
    ...(sections?.length ? { sections } : {}),
    ...(input.ops?.length ? { ops: input.ops } : {}),
    passes: spec.passes ?? { lighting: true, interior: false, terrainBlend: false, weathering: false },
    options: {
      maxBlocks: spec.options?.maxBlocks,
      preview: spec.options?.preview ?? 'ghost',
      replacePolicy: spec.options?.replacePolicy ?? 'keep-natural',
      seed: spec.options?.seed ?? 0,
      ...(spec.options?.immediateLighting !== undefined
        ? { immediateLighting: spec.options.immediateLighting }
        : {}),
      ...(spec.options?.autoConfirm !== undefined ? { autoConfirm: spec.options.autoConfirm } : {}),
    },
  };
  return plan;
}

/** Stable hash of a user prompt, stored in meta for audit without keeping the raw text. */
export function hashPrompt(prompt: string): string {
  return createHash('sha256').update(prompt, 'utf8').digest('hex').slice(0, 32);
}
