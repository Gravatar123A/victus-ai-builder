import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from 'pino';
import { JobService } from '../src/jobs/service.js';
import { Agents } from '../src/pipeline/agents.js';
import { PromptLibrary } from '../src/ai/prompts.js';
import { Hub, type HubSocket } from '../src/ws/hub.js';
import type { Config } from '../src/config.js';
import type { AiClient } from '../src/ai/client.js';
import type { ChatParams, ChatResult, StreamEvent, Usage } from '../src/ai/types.js';
import type { BuildPlan, Bounds } from '../src/dsl/types.js';
import type { RegionScan } from '../src/dsl/scan.js';
import type { Orchestrator } from '../src/pipeline/orchestrator.js';

vi.mock('../src/store/repositories.js', () => ({
  addJobUsage: vi.fn(async () => undefined),
  appendJobEvent: vi.fn(async () => undefined),
  createJob: vi.fn(async () => undefined),
  decideApproval: vi.fn(async () => undefined),
  getJob: vi.fn(async () => null),
  savePlan: vi.fn(async () => undefined),
  savePreview: vi.fn(async () => undefined),
  saveSpec: vi.fn(async () => undefined),
  setIterations: vi.fn(async () => undefined),
  setJobIntent: vi.fn(async () => undefined),
  updateJobStatus: vi.fn(async () => undefined),
  listJobs: vi.fn(async () => []),
}));

vi.mock('../src/quotas/usage.js', () => ({
  checkQuota: vi.fn(async () => ({ allowed: true })),
  recordUsage: vi.fn(async () => undefined),
  periodOf: vi.fn(() => '2026-12'),
}));

vi.mock('../src/quotas/limiter.js', () => ({
  checkRate: vi.fn(async () => ({ allowed: true, resetSeconds: 0 })),
  acquireConcurrency: vi.fn(async () => ({ release: async () => undefined })),
}));

class StubSocket implements HubSocket {
  readonly sent: string[] = [];
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    /* noop */
  }
  last(): Record<string, unknown> {
    return JSON.parse(this.sent.at(-1)!);
  }
}

const USAGE: Usage = {
  promptTokens: 1,
  completionTokens: 1,
  totalTokens: 2,
  cacheHitTokens: 0,
  cacheMissTokens: 1,
  reasoningTokens: 0,
};

class CriticFakeAi implements AiClient {
  async chat(params: ChatParams): Promise<ChatResult> {
    const content = JSON.stringify({
      issues: [{ kind: 'floating_blocks' }],
      fix_ops: [{ op: 'set', at: { x: 1, y: 1, z: 1 }, block: { block: 'wall' } }],
    });
    return {
      content,
      toolCalls: [],
      finishReason: 'stop',
      model: params.model,
      usage: USAGE,
      message: { role: 'assistant', content },
    };
  }
  async chatStream(p: ChatParams, onEvent: (ev: StreamEvent) => void): Promise<ChatResult> {
    const r = await this.chat(p);
    onEvent({ type: 'done', result: r });
    return r;
  }
}

const REGION: Bounds = { min: { x: 10, y: 64, z: 20 }, max: { x: 12, y: 66, z: 22 } };

function scan(): RegionScan {
  return {
    origin: { x: 10, y: 64, z: 20 },
    size: { x: 3, y: 3, z: 3 },
    palette: [
      { key: '_air', block: 'minecraft:air' },
      { key: 'wall', block: 'minecraft:stone' },
    ],
    layers: [{ y: 0, rle: '9:1' }],
    features: [],
    overhangs: [{ x: 1, y: 1, z: 1 }],
    stats: { solidBlocks: 9, dominantKey: 'wall', height: 1, floorY: 0, unloadedColumns: 0 },
  };
}

function makeService(hub: Hub): JobService {
  const config = {
    quotas: { rateLimitRpm: 60, monthlyTokensPerUser: 0, monthlyTokensPerServer: 0, monthlyCostUsd: 0, maxConcurrentPerServer: 1, maxConcurrentGlobal: 8 },
    behaviour: { autofixIterations: 2, regionScanTimeoutMs: 1000, maxBlocksPerJob: 2_000_000, adminApprovalAboveBlocks: 250_000 },
    pricing: { inputPerM: 0.28, outputPerM: 0.42, cacheHitPerM: 0.028 },
  } as unknown as Config;
  const agents = new Agents({
    ai: new CriticFakeAi(),
    prompts: new PromptLibrary(PromptLibrary.defaultDir()),
    models: { builder: 'deepseek-flash', planner: 'deepseek-v4-pro' },
  });
  const logger = { info() {}, error() {}, warn() {}, debug() {} };
  return new JobService({
    config,
    orchestrator: {} as unknown as Orchestrator,
    agents,
    hub,
    logger: logger as unknown as Logger,
  });
}

describe('JobService (edit mode + scans)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('round-trips a region scan through region.request → region.result', async () => {
    const hub = new Hub();
    const socket = new StubSocket();
    hub.addServer({ serverId: 'srv-1', tokenId: 1, socket, connectedAt: 0, lastSeenAt: Date.now() });
    const service = makeService(hub);

    const promise = service.requestRegionScan('srv-1', REGION, null, 'world');
    const sent = socket.last();
    expect(sent.type).toBe('region.request');
    expect(sent.region).toEqual(REGION);

    await service.onServerMessage('srv-1', { type: 'region.result',
      id: sent.id,
      ok: true,
      scan: scan(),
    });
    await expect(promise).resolves.toMatchObject({ origin: { x: 10, y: 64, z: 20 } });
  });

  it('rejects the scan when the server is offline', async () => {
    const service = makeService(new Hub());
    await expect(service.requestRegionScan('srv-off', REGION, null, 'world')).rejects.toThrow(/not connected/);
  });

  it('times out when the plugin never answers', async () => {
    vi.useFakeTimers();
    const hub = new Hub();
    const socket = new StubSocket();
    hub.addServer({ serverId: 'srv-1', tokenId: 1, socket, connectedAt: 0, lastSeenAt: Date.now() });
    const service = makeService(hub);
    const promise = service.requestRegionScan('srv-1', REGION, null, 'world');
    const assertion = expect(promise).rejects.toThrow(/timed out/);
    vi.advanceTimersByTime(5000);
    await assertion;
  });

  it('requires a prompt and a region for an edit', async () => {
    const service = makeService(new Hub());
    await expect(service.submitEdit({ serverId: 'srv-1', prompt: '   ', region: REGION, rateKey: 'user:u1' }))
      .rejects.toThrow(/prompt is required/);
    await expect(service.submitEdit({ serverId: 'srv-1', prompt: 'add windows', rateKey: 'user:u1' }))
      .rejects.toThrow(/region/);
  });

  it('dispatches critic fix ops as a plan.apply anchored at the scan origin', async () => {
    const hub = new Hub();
    const socket = new StubSocket();
    hub.addServer({ serverId: 'srv-1', tokenId: 1, socket, connectedAt: 0, lastSeenAt: Date.now() });
    const service = makeService(hub);

    const plan: BuildPlan = {
      dsl: 'victus-build-dsl',
      version: '1.0',
      anchor: { x: 10, y: 64, z: 20 },
      world: 'world',
      palette: { entries: [{ id: 'wall', block: 'minecraft:stone' }] },
      ops: [],
    };
    const prepared = {
      jobId: 'j1',
      serverId: 'srv-1',
      userId: 'u1',
      username: 'U',
      prompt: 'build a hut',
      world: 'world',
      anchor: { x: 10, y: 64, z: 20 },
      lease: null,
      parentId: null,
      kind: 'build' as const,
      plan,
      iterations: 0,
      scan: scan(),
    };

    const dispatched = await (
      service as unknown as { runCritic: (p: unknown, s: RegionScan) => Promise<boolean> }
    ).runCritic(prepared, scan());

    expect(dispatched).toBe(true);
    expect(prepared.iterations).toBe(1);
    const sent = socket.last();
    expect(sent.type).toBe('plan.apply');
    const sentPlan = sent.plan as BuildPlan;
    expect(sentPlan.anchor).toEqual({ x: 10, y: 64, z: 20 });
    expect(sentPlan.ops).toHaveLength(1);
    expect(sentPlan.bounds).toEqual({ min: { x: 0, y: 0, z: 0 }, max: { x: 2, y: 2, z: 2 } });
  });

  it('rejects undo for an unknown job', async () => {
    const service = makeService(new Hub());
    await expect(service.historyAction('nope', 'undo')).rejects.toThrow(/unknown job/);
  });
});
