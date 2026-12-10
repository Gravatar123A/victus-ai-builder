import { describe, expect, it } from 'vitest';
import { Agents } from '../src/pipeline/agents.js';
import { Orchestrator, type OrchestratorDeps } from '../src/pipeline/orchestrator.js';
import { PromptLibrary } from '../src/ai/prompts.js';
import { validateSchema, validateSemantics } from '../src/dsl/validate.js';
import { KNOWN_GENERATORS } from '../src/dsl/types.js';
import type { AiClient } from '../src/ai/client.js';
import type { ChatParams, ChatResult, StreamEvent, Usage } from '../src/ai/types.js';
import type { StageEvent } from '../src/pipeline/events.js';

/**
 * A fake, deterministic model. It inspects the system prompt to decide which agent is calling, and
 * returns a scripted (but schema-valid) answer — no network. This is the "mocked-LLM integration
 * test": the real Agents + Orchestrator + prompt loading + DSL compose/validate all run end to end.
 */
class FakeAi implements AiClient {
  readonly calls: ChatParams[] = [];

  async chat(params: ChatParams): Promise<ChatResult> {
    this.calls.push(params);
    const system = String(params.messages[0]?.content ?? '');
    const user = String(params.messages[1]?.content ?? '');
    let content = '{}';
    if (system.includes('intent router')) {
      content = JSON.stringify({ intent: 'new' });
    } else if (system.includes('Section Builder')) {
      const id = /"id"\s*:\s*"([^"]+)"/.exec(user)?.[1] ?? 'section';
      content = JSON.stringify({
        section: id,
        ops: [
          {
            op: 'fill',
            region: { min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 2, z: 3 } },
            block: { block: 'wall' },
          },
        ],
      });
    } else if (system.includes('Planner')) {
      content = JSON.stringify({
        intent: 'new',
        name: 'Mock Hut',
        summary: 'a small oak hut',
        style: 'rustic',
        footprint: { min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 3, z: 3 } },
        palette: { name: 'oak', entries: [{ id: 'wall', block: 'minecraft:oak_planks' }] },
        sections: [
          {
            id: 'walls',
            kind: 'walls',
            generator: 'rect_walls',
            dependsOn: [],
            bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 2, z: 3 } },
          },
        ],
        passes: { lighting: true, interior: false, terrainBlend: false, weathering: false },
        options: { maxBlocks: 1000, preview: 'ghost', replacePolicy: 'keep-natural', seed: 1 },
      });
    } else if (system.includes('**Editor**')) {
      content = JSON.stringify({
        mode: 'edit',
        targets: ['roof'],
        ops: [{ op: 'set', at: { x: 0, y: 4, z: 0 }, block: { block: 'wall' } }],
        notes: ['raised the roof'],
      });
    }
    const usage: Usage = {
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
      cacheHitTokens: 0,
      cacheMissTokens: 10,
      reasoningTokens: 0,
    };
    return {
      content,
      toolCalls: [],
      finishReason: 'stop',
      model: params.model,
      usage,
      message: { role: 'assistant', content },
    };
  }

  async chatStream(params: ChatParams, onEvent: (ev: StreamEvent) => void): Promise<ChatResult> {
    const res = await this.chat(params);
    onEvent({ type: 'done', result: res });
    return res;
  }
}

function deps(ai: AiClient, overrides: Partial<OrchestratorDeps['limits']> = {}): OrchestratorDeps {
  const agents = new Agents({
    ai,
    prompts: new PromptLibrary(PromptLibrary.defaultDir()),
    models: { builder: 'deepseek-flash', planner: 'deepseek-v4-pro' },
  });
  return {
    agents,
    pricing: { inputPerM: 0.28, outputPerM: 0.42, cacheHitPerM: 0.028 },
    limits: {
      maxBlocksPerJob: 2_000_000,
      maxHeight: 384,
      worldMinY: -64,
      worldMaxY: 320,
      sectionConcurrency: 2,
      autofixIterations: 2,
      adminApprovalAboveBlocks: 250_000,
      ...overrides,
    },
  };
}

describe('Orchestrator (mocked LLM, end to end)', () => {
  it('routes, plans, builds sections, composes a valid plan and estimates cost', async () => {
    const ai = new FakeAi();
    const orchestrator = new Orchestrator(deps(ai));
    const stages: StageEvent[] = [];

    const out = await orchestrator.runBuild({
      jobId: 'job-1',
      prompt: 'build me a small oak hut',
      anchor: { x: 100, y: 64, z: 200 },
      world: 'world',
      emit: (e) => stages.push(e),
    });

    expect(out.intent).toBe('new');
    expect(out.plan.dsl).toBe('victus-build-dsl');
    expect(out.plan.anchor).toEqual({ x: 100, y: 64, z: 200 });
    expect(out.plan.meta?.promptHash).toHaveLength(32);
    expect(out.plan.sections?.[0]?.ops).toHaveLength(1);
    expect(out.estimate.blocks).toBeGreaterThan(0);
    expect(out.needsApproval).toBe(false);
    expect(out.usage.totalTokens).toBeGreaterThan(0);
    expect(out.costUsd).toBeGreaterThan(0);

    // The composed plan must satisfy both the JSON Schema and the semantic checks.
    expect(validateSchema(out.plan).valid).toBe(true);
    expect(validateSemantics(out.plan, { knownGenerators: new Set(KNOWN_GENERATORS) }).valid).toBe(true);

    // The stage timeline must visit every stage, in order (running + ok events share a stage name).
    const order = [...new Set(stages.map((s) => s.stage))];
    expect(order).toEqual(['routing', 'planning', 'sections', 'validating', 'estimating']);

    // The user prompt must be fenced as untrusted data in the planner call.
    const plannerCall = ai.calls.find((c) => String(c.messages[0]?.content).includes('Planner'));
    expect(String(plannerCall?.messages[1]?.content)).toContain('<<<USER_REQUEST>>>');
  });

  it('flags admin approval for an oversized plan', async () => {
    const orchestrator = new Orchestrator(deps(new FakeAi(), { adminApprovalAboveBlocks: 1 }));
    const out = await orchestrator.runBuild({
      jobId: 'job-2',
      prompt: 'build a small hut',
      anchor: { x: 0, y: 64, z: 0 },
      world: 'world',
      emit: () => undefined,
    });
    expect(out.needsApproval).toBe(true);
  });

  it('fails cleanly when the planner returns unusable JSON', async () => {
    const broken: AiClient = {
      async chat(): Promise<ChatResult> {
        return {
          content: 'this is not json',
          toolCalls: [],
          finishReason: 'stop',
          model: 'deepseek-v4-pro',
          usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, cacheHitTokens: 0, cacheMissTokens: 1, reasoningTokens: 0 },
          message: { role: 'assistant', content: 'this is not json' },
        };
      },
      async chatStream(p, onEvent) {
        const r = await this.chat(p);
        onEvent({ type: 'done', result: r });
        return r;
      },
    };
    const orchestrator = new Orchestrator(deps(broken));
    await expect(
      orchestrator.runBuild({
        jobId: 'job-3',
        prompt: 'build something',
        anchor: { x: 0, y: 0, z: 0 },
        world: 'world',
        emit: () => undefined,
      }),
    ).rejects.toThrow();
  });

  it('runEdit returns targeted diff ops', async () => {
    const orchestrator = new Orchestrator(deps(new FakeAi()));
    const out = await orchestrator.runEdit({
      jobId: 'edit-1',
      prompt: 'make the roof taller',
      region: { min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 3, z: 3 } },
      palette: { entries: [{ id: 'wall', block: 'minecraft:oak_planks' }] },
      features: {},
      layerSlices: 'y=3: wall wall',
      emit: () => undefined,
    });
    expect(out.mode).toBe('edit');
    expect(out.ops.length).toBeGreaterThan(0);
  });
});
