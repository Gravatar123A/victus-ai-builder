import type { Bounds, BuildPlan, PlanPreview, Vec3 } from '../api/types';

/**
 * Client-side port of the gateway's structural preview (gateway/src/dsl/preview.ts). Used when a plan
 * has no gateway preview attached (e.g. a library entry), so the 3D view is always available.
 */
const DEFAULT_MAX_CELLS = 4000;

export function planToPreview(plan: BuildPlan | null, maxCells = DEFAULT_MAX_CELLS): PlanPreview | null {
  if (!plan) return null;
  const palette = (plan.palette?.entries ?? []).map((e) => ({ id: e.id, block: e.block }));
  const sections = (plan.sections ?? []).map((s) => ({ id: s.id, kind: s.kind, bounds: s.bounds }));
  const bounds = plan.bounds ?? inferBounds(plan);
  const cells: { x: number; y: number; z: number; key: string }[] = [];
  let sampled = false;

  const pushBox = (box: Bounds, key: string, step: number): void => {
    for (let x = box.min.x; x <= box.max.x; x += step) {
      for (let y = box.min.y; y <= box.max.y; y += step) {
        for (let z = box.min.z; z <= box.max.z; z += step) {
          if (cells.length >= maxCells) {
            sampled = true;
            return;
          }
          cells.push({ x, y, z, key });
        }
      }
    }
  };

  if (plan.sections?.length) {
    for (const section of plan.sections) {
      if (!section.bounds) continue;
      const step = sectionStep(section.bounds, maxCells, plan.sections.length);
      pushBox(section.bounds, palette[0]?.id ?? 'wall', step);
    }
  } else {
    for (const op of plan.ops ?? []) {
      const box = opBox(op as Record<string, unknown>);
      if (box) pushBox(box, palette[0]?.id ?? 'wall', 2);
    }
  }

  return { bounds, cells, sampled, palette, sections };
}

function sectionStep(box: Bounds, maxCells: number, sectionCount: number): number {
  const volume = (box.max.x - box.min.x + 1) * (box.max.y - box.min.y + 1) * (box.max.z - box.min.z + 1);
  const budgetPerSection = Math.max(16, Math.floor(maxCells / Math.max(1, sectionCount)));
  if (volume <= budgetPerSection) return 1;
  return Math.max(1, Math.ceil(Math.cbrt(volume / budgetPerSection)));
}

function opBox(op: Record<string, unknown>): Bounds | null {
  if (op.region && typeof op.region === 'object') return op.region as Bounds;
  const at = op.at as Vec3 | undefined;
  if (at && op.op === 'set') return { min: at, max: at };
  if (op.center && op.radius) {
    const c = op.center as Vec3;
    const r = Number(op.radius);
    return { min: { x: c.x - r, y: c.y - r, z: c.z - r }, max: { x: c.x + r, y: c.y + r, z: c.z + r } };
  }
  return null;
}

function inferBounds(plan: BuildPlan): Bounds {
  let min: Vec3 = { x: 0, y: 0, z: 0 };
  let max: Vec3 = { x: 0, y: 0, z: 0 };
  let first = true;
  const merge = (b: Bounds): void => {
    if (first) {
      min = { ...b.min };
      max = { ...b.max };
      first = false;
      return;
    }
    min = { x: Math.min(min.x, b.min.x), y: Math.min(min.y, b.min.y), z: Math.min(min.z, b.min.z) };
    max = { x: Math.max(max.x, b.max.x), y: Math.max(max.y, b.max.y), z: Math.max(max.z, b.max.z) };
  };
  for (const section of plan.sections ?? []) if (section.bounds) merge(section.bounds);
  for (const op of plan.ops ?? []) {
    const box = opBox(op as Record<string, unknown>);
    if (box) merge(box);
  }
  return { min, max };
}
