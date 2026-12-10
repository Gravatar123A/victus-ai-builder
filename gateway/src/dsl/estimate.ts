import type { Bounds, BuildOp, BuildPlan, Section, Vec3 } from './types.js';

/**
 * Cheap, deterministic block-count estimate used for the "cost estimate BEFORE running" requirement
 * and for sizing the preview. It never expands ops into a voxel set (that is the plugin's job); it
 * computes upper-bound volumes per primitive and applies a fill factor, which is accurate enough to
 * gate a job and show the player a number they can trust.
 */

export interface Estimate {
  blocks: number;
  materials: Record<string, number>;
  perSection: { id: string; blocks: number }[];
  /** True when the estimate exceeds the configured cap and the plan should be scoped down. */
  overCap: boolean;
}

const SHELL_FACTOR: Record<string, number> = {
  foundation_slab: 0.9,
  rect_walls: 0.22,
  tower: 0.35,
  gable_roof: 0.3,
  hip_roof: 0.32,
  mansard_roof: 0.34,
  dome: 0.35,
  spire: 0.4,
  battlement: 0.25,
  window_bay: 0.15,
  arch_door: 0.2,
  colonnade: 0.25,
  staircase: 0.5,
  floor_plate: 0.6,
  pillar_grid: 0.35,
  tree: 0.5,
  road: 0.7,
  bridge: 0.4,
  ruin: 0.3,
  fountain: 0.35,
  hedge: 0.6,
  terrain_blend: 0.5,
};

function volume(b: Bounds | undefined): number {
  if (!b) {
    return 0;
  }
  return dim(b.max.x - b.min.x + 1) * dim(b.max.y - b.min.y + 1) * dim(b.max.z - b.min.z + 1);
}

function dim(n: number): number {
  return Math.max(0, Math.trunc(n));
}

function opVolume(op: BuildOp): number {
  const tag = op.op;
  if (op.region) {
    return volume(op.region as Bounds);
  }
  if (tag === 'sphere') {
    const r = Number(op.radius ?? 0);
    return (4 / 3) * Math.PI * r ** 3;
  }
  if (tag === 'ellipsoid') {
    const r = op.radii as Vec3 | undefined;
    if (r) {
      return (4 / 3) * Math.PI * r.x * r.y * r.z;
    }
  }
  if (tag === 'cylinder') {
    const r = Number(op.radius ?? 0);
    return Math.PI * r * r * Number(op.height ?? 0);
  }
  if (tag === 'cone' || tag === 'dome') {
    const r = Number(op.radius ?? 0);
    return (Math.PI / 3) * r * r * Number(op.height ?? r);
  }
  if (tag === 'circle') {
    const r = Number(op.radius ?? 0);
    return Math.PI * r * r;
  }
  if (tag === 'ring') {
    const r = Number(op.radius ?? 0);
    return 2 * Math.PI * r * Math.max(1, Number(op.thickness ?? 1));
  }
  if (tag === 'torus') {
    const major = Number(op.major ?? 0);
    const minor = Number(op.minor ?? 1);
    return 2 * Math.PI ** 2 * major * minor * minor;
  }
  if (tag === 'line' || tag === 'polyline') {
    return 16;
  }
  if (tag === 'repeat') {
    const ops = (op.ops as BuildOp[]) ?? [];
    return ops.reduce((sum, o) => sum + opVolume(o), 0) * Number(op.count ?? 1);
  }
  if (tag === 'mirror') {
    const ops = (op.ops as BuildOp[]) ?? [];
    return ops.reduce((sum, o) => sum + opVolume(o), 0) * (op.copy === false ? 1 : 2);
  }
  if (tag === 'group') {
    const ops = (op.ops as BuildOp[]) ?? [];
    return ops.reduce((sum, o) => sum + opVolume(o), 0);
  }
  return 1;
}

function sectionBlocks(section: Section): number {
  const byBounds = volume(section.bounds);
  const factor = (section.generator && SHELL_FACTOR[section.generator]) || 0.35;
  const opsBlocks = (section.ops ?? []).reduce((sum, op) => sum + opVolume(op), 0);
  return Math.max(opsBlocks, Math.round(byBounds * factor));
}

export function estimateBlocks(plan: BuildPlan, maxBlocks = Number.POSITIVE_INFINITY): Estimate {
  const perSection: { id: string; blocks: number }[] = [];
  let total = 0;

  if (plan.sections?.length) {
    for (const section of plan.sections) {
      const blocks = sectionBlocks(section);
      perSection.push({ id: section.id, blocks });
      total += blocks;
    }
  } else {
    total = (plan.ops ?? []).reduce((sum, op) => sum + opVolume(op), 0);
  }

  const materials = materialHistogram(plan, total);
  return {
    blocks: Math.round(total),
    materials,
    perSection,
    overCap: total > maxBlocks,
  };
}

function materialHistogram(plan: BuildPlan, total: number): Record<string, number> {
  const entries = plan.palette?.entries ?? [];
  const out: Record<string, number> = {};
  if (!entries.length) {
    return out;
  }
  const even = Math.round(total / entries.length);
  for (const entry of entries) {
    out[entry.id] = even;
  }
  return out;
}
