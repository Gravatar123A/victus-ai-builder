import type { BuildPlan, PlanPreview } from '../api/types';

export interface PlanDiff {
  addedSections: string[];
  removedSections: string[];
  changedSections: { id: string; from: string; to: string }[];
  paletteAdded: string[];
  paletteRemoved: string[];
  paletteChanged: { block: string; from: string; to: string }[];
  /** Per-material block count delta (positive = more of that material). */
  materialDelta: Record<string, number>;
  /** Voxel cells present only in `next` / only in `prev` (approximate for sampled previews). */
  addedCells: { x: number; y: number; z: number; key: string }[];
  removedCells: { x: number; y: number; z: number; key: string }[];
}

export function emptyDiff(): PlanDiff {
  return {
    addedSections: [],
    removedSections: [],
    changedSections: [],
    paletteAdded: [],
    paletteRemoved: [],
    paletteChanged: [],
    materialDelta: {},
    addedCells: [],
    removedCells: [],
  };
}

/** Structural diff between two plans (optionally with their previews to visualise the change). */
export function diffPlans(prev: BuildPlan | null, next: BuildPlan | null, prevPreview?: PlanPreview | null, nextPreview?: PlanPreview | null): PlanDiff {
  const d = emptyDiff();
  const prevSections = new Map((prev?.sections ?? []).map((s) => [s.id, s] as const));
  const nextSections = new Map((next?.sections ?? []).map((s) => [s.id, s] as const));

  for (const id of nextSections.keys()) if (!prevSections.has(id)) d.addedSections.push(id);
  for (const id of prevSections.keys()) if (!nextSections.has(id)) d.removedSections.push(id);
  for (const [id, s] of nextSections) {
    const before = prevSections.get(id);
    if (before && before.kind !== s.kind) d.changedSections.push({ id, from: before.kind, to: s.kind });
  }

  const prevPal = new Map((prev?.palette?.entries ?? []).map((p) => [p.id, p.block] as const));
  const nextPal = new Map((next?.palette?.entries ?? []).map((p) => [p.id, p.block] as const));
  for (const id of nextPal.keys()) if (!prevPal.has(id)) d.paletteAdded.push(id);
  for (const id of prevPal.keys()) if (!nextPal.has(id)) d.paletteRemoved.push(id);
  for (const [id, block] of nextPal) {
    const before = prevPal.get(id);
    if (before && before !== block) d.paletteChanged.push({ block: id, from: before, to: block });
  }

  if (prevPreview && nextPreview) {
    const prevMap = new Map(prevPreview.cells.map((c) => [key(c), c.key] as const));
    const nextMap = new Map(nextPreview.cells.map((c) => [key(c), c.key] as const));
    for (const [k, ck] of nextMap) if (!prevMap.has(k)) d.addedCells.push(cellFromKey(k, ck));
    for (const [k, ck] of prevMap) if (!nextMap.has(k)) d.removedCells.push(cellFromKey(k, ck));
    // cap the visual diff so a huge build stays responsive
    d.addedCells = d.addedCells.slice(0, 6000);
    d.removedCells = d.removedCells.slice(0, 6000);
  }

  return d;
}

export function diffMaterials(prev: Record<string, number> | null, next: Record<string, number> | null): Record<string, number> {
  const out: Record<string, number> = {};
  const keys = new Set([...Object.keys(prev ?? {}), ...Object.keys(next ?? {})]);
  for (const k of keys) {
    const delta = (next?.[k] ?? 0) - (prev?.[k] ?? 0);
    if (delta !== 0) out[k] = delta;
  }
  return out;
}

function key(c: { x: number; y: number; z: number }): string {
  return `${c.x},${c.y},${c.z}`;
}
function cellFromKey(k: string, key2: string): { x: number; y: number; z: number; key: string } {
  const [x, y, z] = k.split(',').map(Number);
  return { x: x ?? 0, y: y ?? 0, z: z ?? 0, key: key2 };
}
