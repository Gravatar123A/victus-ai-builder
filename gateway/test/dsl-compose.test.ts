import { describe, expect, it } from 'vitest';
import { estimateBlocks } from '../src/dsl/estimate.js';
import { composePlan, hashPrompt } from '../src/dsl/compose.js';
import { buildPlanPreview } from '../src/dsl/preview.js';
import type { BuildPlan, PlanSpec } from '../src/dsl/types.js';

const spec: PlanSpec = {
  intent: 'new',
  name: 'Hall',
  summary: 'a long hall',
  style: 'medieval',
  footprint: { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 10, z: 40 } },
  palette: {
    name: 'oak',
    entries: [
      { id: 'wall', block: 'minecraft:oak_planks' },
      { id: 'roof', block: 'minecraft:dark_oak_planks' },
    ],
  },
  sections: [
    {
      id: 'walls',
      kind: 'walls',
      generator: 'rect_walls',
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 10, z: 40 } },
    },
    {
      id: 'roof',
      kind: 'roof',
      generator: 'gable_roof',
      bounds: { min: { x: 0, y: 10, z: 0 }, max: { x: 20, y: 16, z: 40 } },
    },
  ],
  options: { maxBlocks: 2_000_000, preview: 'ghost', replacePolicy: 'keep-natural', seed: 7 },
};

describe('estimateBlocks', () => {
  it('estimates a positive, monotonic block count with per-section detail', () => {
    const plan = composePlan({ spec, anchor: { x: 0, y: 64, z: 0 }, sectionOps: { walls: [], roof: [] } });
    const est = estimateBlocks(plan, 2_000_000);
    expect(est.blocks).toBeGreaterThan(0);
    expect(est.perSection.map((s) => s.id)).toEqual(['walls', 'roof']);
    expect(est.overCap).toBe(false);
    expect(Object.keys(est.materials)).toEqual(['wall', 'roof']);
  });

  it('reports overCap when the volume exceeds the cap', () => {
    const plan = composePlan({ spec, anchor: { x: 0, y: 64, z: 0 } });
    const est = estimateBlocks(plan, 100);
    expect(est.overCap).toBe(true);
  });

  it('estimates inline-op plans from their op volumes', () => {
    const plan: BuildPlan = {
      dsl: 'victus-build-dsl',
      version: '1.0',
      anchor: { x: 0, y: 0, z: 0 },
      ops: [
        { op: 'fill', region: { min: { x: 0, y: 0, z: 0 }, max: { x: 9, y: 9, z: 9 } }, block: { block: 'wall' } },
      ],
    };
    expect(estimateBlocks(plan).blocks).toBe(1000);
  });
});

describe('composePlan', () => {
  it('assembles a valid envelope and applies defaults', () => {
    const plan = composePlan({
      spec,
      anchor: { x: 10, y: 70, z: -5 },
      world: 'world',
      promptHash: hashPrompt('build a hall'),
      sectionOps: { walls: [{ op: 'fill', region: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, block: { block: 'wall' } }] },
    });
    expect(plan.dsl).toBe('victus-build-dsl');
    expect(plan.version).toBe('1.0');
    expect(plan.anchor).toEqual({ x: 10, y: 70, z: -5 });
    expect(plan.meta?.name).toBe('Hall');
    expect(plan.meta?.intent).toBe('new');
    expect(plan.meta?.promptHash).toBe(hashPrompt('build a hall'));
    expect(plan.options?.replacePolicy).toBe('keep-natural');
    expect(plan.options?.preview).toBe('ghost');
    expect(plan.sections?.find((s) => s.id === 'walls')?.ops).toHaveLength(1);
  });

  it('produces a stable, short prompt hash', () => {
    const h = hashPrompt('same prompt');
    expect(h).toBe(hashPrompt('same prompt'));
    expect(h).toHaveLength(32);
  });
});

describe('buildPlanPreview', () => {
  it('produces section boxes and honours the cell cap', () => {
    const plan = composePlan({ spec, anchor: { x: 0, y: 0, z: 0 } });
    const full = buildPlanPreview(plan, 100_000);
    expect(full.cells.length).toBeGreaterThan(0);
    expect(full.sampled).toBe(false);
    expect(full.sections).toHaveLength(2);

    const capped = buildPlanPreview(plan, 50);
    expect(capped.cells.length).toBeLessThanOrEqual(50);
    expect(capped.sampled).toBe(true);
  });
});
