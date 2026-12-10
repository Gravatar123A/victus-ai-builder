import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from 'pino';
import { JobService } from '../src/jobs/service.js';
import { Hub } from '../src/ws/hub.js';
import type { Config } from '../src/config.js';
import type { Agents } from '../src/pipeline/agents.js';
import type { BuildOutput, Orchestrator } from '../src/pipeline/orchestrator.js';
import type { JobRow } from '../src/store/repositories.js';
import * as repo from '../src/store/repositories.js';
import { acquireConcurrency } from '../src/quotas/limiter.js';

vi.mock('../src/store/repositories.js', () => ({
  addJobUsage: vi.fn(async () => undefined), appendJobEvent: vi.fn(async () => undefined), createJob: vi.fn(), decideApproval: vi.fn(),
  getJob: vi.fn(), savePlan: vi.fn(), savePreview: vi.fn(), saveSpec: vi.fn(),
  setIterations: vi.fn(), setJobIntent: vi.fn(), updateJobStatus: vi.fn(),
}));
vi.mock('../src/quotas/usage.js', () => ({
  checkQuota: vi.fn(async () => ({ allowed: true })), recordUsage: vi.fn(), periodOf: () => '2026-12',
}));
vi.mock('../src/quotas/limiter.js', () => ({
  checkRate: vi.fn(async () => ({ allowed: true })), acquireConcurrency: vi.fn(),
}));

const rows = new Map<string, JobRow>();
const release = vi.fn(async () => undefined);
const output: BuildOutput = {
  intent: 'new', spec: { name: 'test', intent: 'new' } as BuildOutput['spec'],
  plan: { dsl: 'victus-build-dsl', version: '1.0', anchor: { x: 0, y: 100, z: 0 }, world: 'world', ops: [
    { op: 'set', at: { x: 0, y: 0, z: 0 }, block: { block: 'minecraft:stone' } },
  ] },
  estimate: { blocks: 1, materials: { 'minecraft:stone': 1 }, perSection: [], overCap: false },
  usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, cacheHitTokens: 0, cacheMissTokens: 1, reasoningTokens: 0 },
  costUsd: 0, warnings: [], needsApproval: false,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

function setup(runBuild = vi.fn(async () => output)) {
  const sent: Record<string, unknown>[] = [];
  const hub = new Hub();
  for (const serverId of ['srv-1', 'srv-2']) {
    hub.addServer({ serverId, tokenId: 1, connectedAt: 0, lastSeenAt: Date.now(), socket: {
      send: (data) => { sent.push({ ...JSON.parse(data), target: serverId }); }, close() {},
    } });
  }
  const config = {
    quotas: { rateLimitRpm: 60, maxConcurrentPerServer: 1, maxConcurrentGlobal: 4 },
    behaviour: { regionScanTimeoutMs: 5000, autofixIterations: 1, maxBlocksPerJob: 10000 },
    pricing: { inputPerM: 0, outputPerM: 0, cacheHitPerM: 0 },
  } as unknown as Config;
  const critique = vi.fn(async () => { throw new Error('provider unavailable'); });
  const service = new JobService({ config, hub, orchestrator: { runBuild } as unknown as Orchestrator,
    agents: { critique } as unknown as Agents, logger: { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger });
  return { service, sent, runBuild, critique };
}

async function submit(service: JobService, serverId = 'srv-1') {
  return service.submitBuild({ serverId, userId: '344', prompt: 'one stone block', rateKey: 'u344' });
}

beforeEach(() => {
  vi.clearAllMocks(); rows.clear();
  vi.mocked(acquireConcurrency).mockResolvedValue({ serverId: 'srv-1', release });
  vi.mocked(repo.createJob).mockImplementation(async (input) => {
    rows.set(input.id, { ...input, status: 'queued', plan: output.plan } as JobRow);
  });
  vi.mocked(repo.getJob).mockImplementation(async (id) => rows.get(id) ?? null);
  vi.mocked(repo.updateJobStatus).mockImplementation(async (id, status, error) => {
    const row = rows.get(id);
    if (row) { row.status = status; row.error = error ?? null; }
  });
});
afterEach(() => vi.useRealTimers());

describe('job lifecycle', () => {
  it('cancels planning and prevents dispatch even if a model ignores its AbortSignal', async () => {
    const pending = deferred<BuildOutput>();
    const { service, sent, runBuild } = setup(vi.fn(() => pending.promise));
    const { jobId } = await submit(service);
    await vi.waitFor(() => expect(runBuild).toHaveBeenCalled());
    await service.cancel(jobId);
    pending.resolve(output);
    await new Promise(setImmediate);
    expect(rows.get(jobId)?.status).toBe('cancelled');
    expect(sent.some((m) => m.type === 'plan.apply')).toBe(false);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('stop all cancels only jobs on the requested server, including planning', async () => {
    const pending = deferred<BuildOutput>();
    const { service, sent, runBuild } = setup(vi.fn(() => pending.promise));
    const a = await submit(service);
    const b = await submit(service, 'srv-2');
    await vi.waitFor(() => expect(runBuild).toHaveBeenCalledTimes(2));
    await service.stopAll('srv-1');
    pending.resolve(output);
    await vi.waitFor(() => expect(sent.some((m) => m.type === 'plan.apply' && m.target === 'srv-2')).toBe(true));
    expect(rows.get(a.jobId)?.status).toBe('cancelled');
    expect(rows.get(b.jobId)?.status).toBe('executing');
    expect(sent.some((m) => m.type === 'plan.apply' && m.target === 'srv-1')).toBe(false);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('releases admission when persisting a new job fails', async () => {
    vi.mocked(repo.createJob).mockRejectedValueOnce(new Error('database failed'));
    const { service, runBuild } = setup();
    await expect(submit(service)).rejects.toThrow('database failed');
    expect(release).toHaveBeenCalledTimes(1);
    expect(runBuild).not.toHaveBeenCalled();
  });

  it('persists plugin rejection details and releases the job exactly once', async () => {
    const { service, sent } = setup();
    const { jobId } = await submit(service);
    await vi.waitFor(() => expect(sent.some((m) => m.type === 'plan.apply')).toBe(true));
    await service.onServerMessage('srv-1', { type: 'job.result', id: jobId, status: 'failed', error: 'Target chunks are not loaded' });
    await service.onServerMessage('srv-1', { type: 'job.result', id: jobId, status: 'failed' });
    expect(rows.get(jobId)).toMatchObject({ status: 'failed', error: 'Target chunks are not loaded' });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('ignores foreign server results and late completion after cancellation', async () => {
    const pending = deferred<BuildOutput>();
    const { service, runBuild } = setup(vi.fn(() => pending.promise));
    const { jobId } = await submit(service);
    await vi.waitFor(() => expect(runBuild).toHaveBeenCalled());
    await service.onServerMessage('srv-2', { type: 'job.result', id: jobId, status: 'done' });
    expect(rows.get(jobId)?.status).toBe('planning');
    await service.cancel(jobId);
    await service.onServerMessage('srv-1', { type: 'job.result', id: jobId, status: 'done' });
    pending.resolve(output);
    expect(rows.get(jobId)?.status).toBe('cancelled');
  });

  it('finishes a placed build and releases admission if the critic provider fails', async () => {
    const { service, sent, critique } = setup();
    const { jobId } = await submit(service);
    await vi.waitFor(() => expect(sent.some((m) => m.type === 'plan.apply')).toBe(true));
    await service.onServerMessage('srv-1', { type: 'job.result', id: jobId, status: 'done', scan: {
      origin: { x: 0, y: 100, z: 0 }, size: { x: 1, y: 1, z: 1 }, palette: [], layers: [], features: [], overhangs: [], stats: {},
    } });
    expect(critique).toHaveBeenCalled();
    expect(rows.get(jobId)?.status).toBe('done');
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('acknowledged panel history', () => {
  function seed() { rows.set('j1', { id: 'j1', serverId: 'srv-1', userId: '344', status: 'done', plan: output.plan } as JobRow); }

  it('waits for the matching game server and sends the exact job, owner and world', async () => {
    seed(); const { service, sent } = setup();
    const result = service.historyAction('j1', 'undo');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const msg = sent[0]!;
    expect(msg).toMatchObject({ type: 'history.undo', jobId: 'j1', player: '344', world: 'world' });
    const resolved = vi.fn(); void result.then(resolved);
    await service.onServerMessage('srv-2', { type: 'history.result', id: msg.id, ok: true, blocks: 100 });
    expect(resolved).not.toHaveBeenCalled();
    await service.onServerMessage('srv-1', { type: 'history.result', id: msg.id, ok: true, blocks: 1 });
    await expect(result).resolves.toMatchObject({ delivered: 1, player: '344', blocks: 1 });
  });

  it('reports a plugin refusal rather than claiming success on dispatch', async () => {
    seed(); const { service, sent } = setup();
    const result = service.historyAction('j1', 'redo');
    const assertion = expect(result).rejects.toThrow('snapshot unavailable');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await service.onServerMessage('srv-1', { type: 'history.result', id: sent[0]!.id, ok: false, error: 'snapshot unavailable' });
    await assertion;
  });

  it('times out missing acknowledgements and rejects an offline server', async () => {
    seed(); vi.useFakeTimers(); const { service } = setup();
    const assertion = expect(service.historyAction('j1', 'undo')).rejects.toThrow(/Timed out/);
    await vi.advanceTimersByTimeAsync(5001); await assertion;
    const offline = new JobService({ hub: new Hub(), config: { behaviour: { regionScanTimeoutMs: 5000 } } as Config } as ConstructorParameters<typeof JobService>[0]);
    await expect(offline.historyAction('j1', 'undo')).rejects.toThrow(/not connected/);
  });
});
