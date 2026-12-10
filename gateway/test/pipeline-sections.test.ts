import { describe, expect, it } from 'vitest';
import { runSections, topoLevels } from '../src/pipeline/sections.js';
import { emptyUsage, type ChatResult } from '../src/ai/types.js';
import type { Agents, AgentResult } from '../src/pipeline/agents.js';
import type { BuildOp, PlanSpec, Section } from '../src/dsl/types.js';
import type { StageEvent } from '../src/pipeline/events.js';

describe('topoLevels', () => {
  const s = (id: string, dependsOn: string[] = []): Section => ({ id, kind: 'other', dependsOn, ops: [] });

  it('groups independent sections and orders dependencies', () => {
    const levels = topoLevels([s('a'), s('b', ['a']), s('c', ['a']), s('d', ['b', 'c'])]);
    expect(levels[0]).toEqual(['a']);
    expect(levels[1]).toEqual(['b', 'c']);
    expect(levels[2]).toEqual(['d']);
  });

  it('falls back to declaration order on a cycle instead of looping forever', () => {
    const levels = topoLevels([s('a', ['b']), s('b', ['a'])]);
    expect(levels.flat().sort()).toEqual(['a', 'b']);
  });

  it('ignores dependencies on unknown sections', () => {
    const levels = topoLevels([s('a', ['ghost'])]);
    expect(levels).toEqual([['a']]);
  });
});

function result(ops: BuildOp[], usageTokens = 5): AgentResult<{ section?: string; ops: BuildOp[] }> {
  return {
    value: { ops },
    raw: '{}',
    usage: { ...emptyUsage(), totalTokens: usageTokens, completionTokens: usageTokens },
  };
}

describe('runSections', () => {
  const plan: PlanSpec = {
    intent: 'new',
    name: 'p',
    sections: [
      { id: 'foundation', kind: 'foundation', dependsOn: [], ops: [] },
      { id: 'walls', kind: 'walls', dependsOn: ['foundation'], ops: [] },
    ],
  };

  it('builds every section and reports usage', async () => {
    const events: StageEvent[] = [];
    const calls: string[] = [];
    const agents = {
      buildSection: async (_p: PlanSpec, section: Section) => {
        calls.push(section.id);
        return result([{ op: 'set', at: { x: 0, y: 0, z: 0 }, block: { block: 'wall' } }]);
      },
    } as unknown as Agents;

    const out = await runSections(agents, plan, { emit: (e) => events.push(e), concurrency: 2 });
    expect(Object.keys(out.opsBySection).sort()).toEqual(['foundation', 'walls']);
    expect(out.failed).toEqual([]);
    expect(out.usage.totalTokens).toBe(10);
    // Dependency order is respected: foundation is asked for before walls.
    expect(calls.indexOf('foundation')).toBeLessThan(calls.indexOf('walls'));
    expect(events.at(-1)?.status).toBe('ok');
  });

  it('repairs a section once when the validator complains', async () => {
    let attempts = 0;
    const agents = {
      buildSection: async () => {
        attempts++;
        return result([{ op: 'set', at: { x: 0, y: 0, z: 0 }, block: { block: 'wall' } }]);
      },
    } as unknown as Agents;

    const validate = (() => {
      // Fail the first attempt only.
      let n = 0;
      return () => (++n === 1 ? ['bad op'] : []);
    })();

    await runSections(agents, plan, { emit: () => undefined, validate });
    // foundation + walls, plus one repair for the first failing section.
    expect(attempts).toBe(3);
  });

  it('marks a section failed when the builder returns nothing usable', async () => {
    const agents = {
      buildSection: async (): Promise<AgentResult<{ section?: string; ops: BuildOp[] }>> => ({
        value: null,
        raw: '',
        usage: emptyUsage(),
      }),
    } as unknown as Agents;
    const out = await runSections(agents, plan, { emit: () => undefined });
    expect(out.failed.length).toBeGreaterThan(0);
    expect(Object.keys(out.opsBySection)).toEqual([]);
  });
});
