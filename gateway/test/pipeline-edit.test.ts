import { describe, expect, it } from 'vitest';
import { Agents } from '../src/pipeline/agents.js';
import { Orchestrator } from '../src/pipeline/orchestrator.js';
import { PromptLibrary } from '../src/ai/prompts.js';
import { priorPlanContext } from '../src/dsl/context.js';
import { editContextFromScan, type RegionScan } from '../src/dsl/scan.js';
import type { AiClient } from '../src/ai/client.js';
import type { ChatParams, ChatResult, StreamEvent, Usage } from '../src/ai/types.js';
import type { BuildPlan } from '../src/dsl/types.js';

const USAGE: Usage = {
  promptTokens: 10,
  completionTokens: 5,
  totalTokens: 15,
  cacheHitTokens: 0,
  cacheMissTokens: 10,
  reasoningTokens: 0,
};

/** Deterministic editor + critic: no network. */
class EditFakeAi implements AiClient {
  readonly calls: ChatParams[] = [];

  async chat(params: ChatParams): Promise<ChatResult> {
    this.calls.push(params);
    const system = String(params.messages[0]?.content ?? '');
    let content = '{}';
    if (system.includes('Editor')) {
      content = JSON.stringify({
        mode: 'edit',
        targets: ['windows_north'],
        ops: [
          { op: 'replace', selector: { paletteKey: 'wall' }, block: { block: 'glass' }, region: { min: { x: 1, y: 1, z: 0 }, max: { x: 1, y: 2, z: 0 } } },
        ],
        notes: ['glazed the north opening'],
      });
    } else if (system.includes('Critic')) {
      content = JSON.stringify({
        issues: [{ kind: 'floating_block', where: { x: 1, y: 1, z: 1 } }],
        fix_ops: [{ op: 'set', at: { x: 1, y: 1, z: 1 }, block: { block: 'stone' } }],
      });
    }
    return {
      content,
      toolCalls: [],
      finishReason: 'stop',
      model: params.model,
      usage: USAGE,
      message: { role: 'assistant', content },
    };
  }

  async chatStream(params: ChatParams, onEvent: (ev: StreamEvent) => void): Promise<ChatResult> {
    const res = await this.chat(params);
    onEvent({ type: 'done', result: res });
    return res;
  }
}

function scan(): RegionScan {
  return {
    origin: { x: 10, y: 64, z: 20 },
    size: { x: 3, y: 3, z: 3 },
    palette: [
      { key: '_air', block: 'minecraft:air' },
      { key: 'wall', block: 'minecraft:stone_bricks' },
    ],
    layers: [{ y: 0, rle: '9:1' }],
    features: [{ kind: 'windows', id: 'windows_north', bounds: { min: { x: 1, y: 1, z: 0 }, max: { x: 1, y: 2, z: 0 } } }],
    overhangs: [{ x: 1, y: 1, z: 1 }],
    stats: { solidBlocks: 9, dominantKey: 'wall', height: 1, floorY: 0, unloadedColumns: 0 },
  };
}

function agents(ai: AiClient): Agents {
  return new Agents({
    ai,
    prompts: new PromptLibrary(PromptLibrary.defaultDir()),
    models: { builder: 'deepseek-flash', planner: 'deepseek-v4-pro' },
  });
}

describe('edit mode (mocked LLM)', () => {
  it('runEdit returns targeted ops using scan-derived context', async () => {
    const ai = new EditFakeAi();
    const orchestrator = new Orchestrator({
      agents: agents(ai),
      pricing: { inputPerM: 0.28, outputPerM: 0.42, cacheHitPerM: 0.028 },
      limits: {
        maxBlocksPerJob: 2_000_000,
        maxHeight: 384,
        worldMinY: -64,
        worldMaxY: 320,
        sectionConcurrency: 2,
        autofixIterations: 2,
        adminApprovalAboveBlocks: 250_000,
      },
    });
    const ctx = editContextFromScan(scan());
    const out = await orchestrator.runEdit({
      jobId: 'edit-1',
      prompt: 'put glass in the north windows',
      region: ctx.region,
      palette: ctx.palette,
      features: ctx.features,
      layerSlices: ctx.layerSlices,
      emit: () => undefined,
    });
    expect(out.mode).toBe('edit');
    expect(out.ops).toHaveLength(1);
    expect(out.targets).toContain('windows_north');
    // The editor call must fence the user request as untrusted data.
    const editorCall = ai.calls.find((c) => String(c.messages[0]?.content).includes('Editor'));
    expect(String(editorCall?.messages[1]?.content)).toContain('<<<USER_REQUEST>>>');
  });

  it('critique returns fix ops from a scan', async () => {
    const ai = new EditFakeAi();
    const result = await agents(ai).critique(
      { min: { x: 0, y: 0, z: 0 }, max: { x: 2, y: 2, z: 2 } },
      { entries: [{ id: 'wall', block: 'minecraft:stone_bricks' }] },
      [{ x: 1, y: 1, z: 1 }],
      scan(),
      1,
      2,
    );
    expect(result.value?.fix_ops).toHaveLength(1);
    expect(result.value?.issues).toHaveLength(1);
    const criticCall = ai.calls.find((c) => String(c.messages[0]?.content).includes('Critic'));
    expect(String(criticCall?.messages[1]?.content)).toContain('DECLARED_OVERRHANGS');
  });
});

describe('priorPlanContext', () => {
  it('renders a compact, model-readable summary of a prior plan', () => {
    const plan: BuildPlan = {
      dsl: 'victus-build-dsl',
      version: '1.0',
      meta: { name: 'Oak Hut', intent: 'new' },
      anchor: { x: 0, y: 64, z: 0 },
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 5, y: 4, z: 5 } },
      palette: { entries: [{ id: 'wall', block: 'minecraft:oak_planks' }] },
      sections: [
        {
          id: 'walls',
          kind: 'walls',
          bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 5, y: 3, z: 5 } },
          ops: [{ op: 'fill', region: { min: { x: 0, y: 0, z: 0 }, max: { x: 5, y: 3, z: 5 } }, block: { block: 'wall' } }],
        },
      ],
    };
    const ctx = priorPlanContext(plan);
    expect(ctx).toContain('Oak Hut');
    expect(ctx).toContain('Palette keys: wall');
    expect(ctx).toContain('walls [walls]');
    expect(ctx).toContain('fill@0,0,0:wall');
  });
});
