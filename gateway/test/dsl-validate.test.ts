import { describe, expect, it } from 'vitest';
import { assertValidPlan, validateSchema, validateSemantics } from '../src/dsl/validate.js';
import type { BuildPlan } from '../src/dsl/types.js';

const fill = {
  op: 'fill',
  region: { min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 2, z: 3 } },
  block: { block: 'wall' },
};

function plan(overrides: Partial<BuildPlan> = {}): BuildPlan {
  return {
    dsl: 'victus-build-dsl',
    version: '1.0',
    meta: { name: 'Hut', intent: 'new', author: 'test', createdAt: '2026-01-01T00:00:00.000Z' },
    anchor: { x: 0, y: 64, z: 0 },
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 2, z: 3 } },
    palette: { entries: [{ id: 'wall', block: 'minecraft:oak_planks' }] },
    ops: [fill],
    ...overrides,
  };
}

describe('validateSchema', () => {
  it('accepts a minimal ops plan', () => {
    expect(validateSchema(plan()).valid).toBe(true);
  });

  it('accepts a sections-only plan (regression: top-level anyOf)', () => {
    const p = plan({ ops: undefined, sections: [{ id: 'walls', kind: 'walls', ops: [fill] }] });
    expect(validateSchema(p).valid).toBe(true);
  });

  it('rejects a plan missing the dsl tag', () => {
    const p = plan();
    delete (p as Record<string, unknown>).dsl;
    expect(validateSchema(p).valid).toBe(false);
  });

  it('rejects an unknown op', () => {
    expect(validateSchema(plan({ ops: [{ op: 'explode' }] as never })).valid).toBe(false);
  });

  it('rejects extra properties on an op (additionalProperties: false)', () => {
    expect(validateSchema(plan({ ops: [{ ...fill, extra: 1 }] as never })).valid).toBe(false);
  });

  it('rejects a non-integer coordinate', () => {
    expect(
      validateSchema(plan({ anchor: { x: 0.5, y: 64, z: 0 } })).valid,
    ).toBe(false);
  });
});

describe('validateSemantics', () => {
  const known = new Set(['rect_walls']);

  it('passes a plan whose palette keys all resolve', () => {
    const result = validateSemantics(plan(), { knownGenerators: known });
    expect(result.valid).toBe(true);
  });

  it('flags an unknown palette key', () => {
    const result = validateSemantics(plan({ ops: [{ ...fill, block: { block: 'nope' } }] as never }), { knownGenerators: known });
    expect(result.valid).toBe(false);
    expect(result.issues[0]!.message).toMatch(/unknown palette key 'nope'/);
  });

  it('flags an unknown section dependency', () => {
    const p = plan({ ops: undefined, sections: [{ id: 'roof', kind: 'roof', dependsOn: ['missing'], ops: [fill] }] });
    const result = validateSemantics(p, { knownGenerators: known });
    expect(result.issues.some((i) => /unknown section 'missing'/.test(i.message))).toBe(true);
  });

  it('flags a dependency cycle', () => {
    const p = plan({
      ops: undefined,
      sections: [
        { id: 'a', kind: 'walls', dependsOn: ['b'], ops: [fill] },
        { id: 'b', kind: 'roof', dependsOn: ['a'], ops: [fill] },
      ],
    });
    const result = validateSemantics(p, { knownGenerators: known });
    expect(result.issues.some((i) => /cycle/.test(i.message))).toBe(true);
  });

  it('flags an unknown generator', () => {
    const p = plan({ ops: undefined, sections: [{ id: 'a', kind: 'walls', generator: 'made_up', ops: [fill] }] });
    const result = validateSemantics(p, { knownGenerators: known });
    expect(result.issues.some((i) => /unknown generator 'made_up'/.test(i.message))).toBe(true);
  });

  it('flags a plan with neither ops nor sections', () => {
    const result = validateSemantics(plan({ ops: undefined }), { knownGenerators: known });
    expect(result.issues.some((i) => /neither ops nor sections/.test(i.message))).toBe(true);
  });

  it('flags a denied block', () => {
    const p = plan({ ops: [{ op: 'fill', region: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, block: { block: 'minecraft:tnt' } }] as never });
    const result = validateSemantics(p, { knownGenerators: known, deniedBlocks: new Set(['minecraft:tnt']) });
    expect(result.issues.some((i) => /denied block/.test(i.message))).toBe(true);
  });
});

describe('assertValidPlan', () => {
  it('does not throw for a valid plan', () => {
    expect(() => assertValidPlan(plan(), { knownGenerators: new Set(['rect_walls']) })).not.toThrow();
  });

  it('throws with a validation_failed code for an invalid plan', () => {
    expect(() => assertValidPlan({})).toThrowError(/validation failed/);
  });
});
