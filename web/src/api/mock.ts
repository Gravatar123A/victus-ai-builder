import type { Api } from './client';
import type {
  BuildPlan,
  Bounds,
  EditRequest,
  GatewayConfig,
  HistoryActionResult,
  Job,
  JobEvent,
  JobSummary,
  LibraryEntry,
  PaletteEntry,
  PanelWsMessage,
  PlanPreview,
  RegionScan,
  ScanRequest,
  Server,
  ServerToken,
  UsageResponse,
  Vec3,
} from './types';
import type { SocketHandlers } from './ws';

const now = () => new Date().toISOString();
const uuid = () => (globalThis.crypto?.randomUUID?.() ?? `mock-${Math.random().toString(36).slice(2)}`);

/**
 * A self-contained fake gateway so the UI can be developed, demoed and screenshotted without a live
 * server (set `VITE_MOCK=1`). It implements the same `Api` surface and a fake panel socket that
 * streams a job through the pipeline stages.
 */
export class MockApi implements Api {
  private servers: Server[] = [
    { id: 'srv_demo_1', name: 'Survival Network', ownerUserId: 'u_ada', disabled: false, hasByoKey: false, createdAt: now() },
    { id: 'srv_demo_2', name: 'Creative Plot', ownerUserId: 'u_ada', disabled: false, hasByoKey: true, createdAt: now() },
  ];
  private jobs = new Map<string, Job>();
  private library: LibraryEntry[] = [];
  private bus = new EventTarget();

  constructor() {
    this.seed();
  }

  // ---------------------------------------------------------------- events

  /** A fake panel socket. `connect()` is a no-op; handlers receive scripted job events. */
  socket(handlers: SocketHandlers): { connect(): void; subscribe(id: string): void; close(): void } {
    const onChange = (ev: Event) => handlers.onMessage?.((ev as CustomEvent<PanelWsMessage>).detail);
    this.bus.addEventListener('msg', onChange);
    return {
      connect: () => handlers.onState?.('open'),
      subscribe: () => undefined,
      close: () => this.bus.removeEventListener('msg', onChange),
    };
  }

  private push(serverId: string, msg: PanelWsMessage): void {
    this.bus.dispatchEvent(new CustomEvent('msg', { detail: { v: 1, serverId, ...msg } }));
  }

  // ---------------------------------------------------------------- servers

  async listServers(): Promise<Server[]> {
    return [...this.servers];
  }
  async getServer(id: string): Promise<{ server: Server; connected: boolean }> {
    const server = this.servers.find((s) => s.id === id) ?? this.servers[0]!;
    return { server, connected: true };
  }
  async setServerDisabled(id: string, disabled: boolean): Promise<void> {
    const s = this.servers.find((x) => x.id === id);
    if (s) s.disabled = disabled;
  }
  async listServerTokens(): Promise<ServerToken[]> {
    return [{ id: 1, label: 'initial', createdAt: now(), revokedAt: null, lastSeenAt: now() }];
  }
  async issueServerToken(): Promise<{ token: string; label: string }> {
    return { token: `mock_${Math.random().toString(36).slice(2)}`, label: 'initial' };
  }
  async setServerByoKey(id: string, apiKey: string | null): Promise<void> {
    const s = this.servers.find((x) => x.id === id);
    if (s) s.hasByoKey = apiKey !== null;
  }
  async reloadServerConfig(): Promise<{ delivered: number }> {
    return { delivered: 1 };
  }
  async getGatewayConfig(): Promise<GatewayConfig> {
    return {
      ai: { builderModel: 'deepseek/deepseek-v4.1-flash', plannerModel: 'deepseek/deepseek-v4.1-flash', thinking: 'auto', reasoningEffort: 'high', supportedModels: ['deepseek/deepseek-v4.1-flash', 'deepseek-v4.1-flash'] },
      providers: {
        default: 'openrouter',
        available: [
          { id: 'openrouter', label: 'OpenRouter', builderModel: 'deepseek/deepseek-v4.1-flash', plannerModel: 'deepseek/deepseek-v4.1-flash' },
          { id: 'regolo', label: 'Regolo AI', builderModel: 'deepseek-v4.1-flash', plannerModel: 'deepseek-v4.1-flash' },
        ],
      },
      behaviour: { maxBlocksPerJob: 2_000_000, maxHeight: 384, worldMinY: -64, worldMaxY: 320, sectionConcurrency: 4, autofixIterations: 2, adminApprovalAboveBlocks: 250_000 },
      quotas: { monthlyTokensPerUser: 2_000_000, monthlyTokensPerServer: 50_000_000, monthlyCostUsd: 200, rateLimitRpm: 60, maxConcurrentPerServer: 1, maxConcurrentGlobal: 8 },
      pricing: { inputPerM: 0.28, outputPerM: 0.42, cacheHitPerM: 0.028 },
      generators: ['box', 'sphere', 'cylinder', 'hollow_box', 'rect_walls', 'floor', 'gable_roof', 'hip_roof', 'window_row', 'doorway', 'staircase', 'pillar_row', 'arch', 'tree', 'path', 'bridge', 'tower', 'courtyard'],
      dslVersion: '1.0',
      deepseekBaseUrl: 'https://openrouter.ai/api/v1',
      regoloBaseUrl: 'https://api.regolo.ai/v1',
    };
  }

  // ---------------------------------------------------------------- jobs

  async submitBuild(id: string, body: { prompt: string; world?: string; anchor?: Vec3; continueFrom?: string; provider?: string }): Promise<{ jobId: string; accepted: boolean }> {
    const jobId = uuid();
    const job: Job = {
      id: jobId,
      serverId: id,
      userId: 'u_ada',
      username: 'ada',
      prompt: body.prompt,
      intent: 'new',
      status: 'planning',
      blockCount: null,
      iterations: 0,
      costUsd: 0,
      error: null,
      createdAt: now(),
      updatedAt: now(),
      spec: null,
      plan: null,
      preview: null,
      materials: null,
      tokensIn: 0,
      tokensOut: 0,
      cacheHitTokens: 0,
      approvedBy: null,
      approvedAt: null,
      startedAt: null,
      finishedAt: null,
    };
    this.jobs.set(jobId, job);
    this.simulate(id, jobId, body.prompt);
    return { jobId, accepted: true };
  }

  private stage(serverId: string, jobId: string, stage: string, status: string, detail?: string): void {
    this.push(serverId, { type: 'stage', id: jobId, stage, status, detail });
    const job = this.jobs.get(jobId);
    if (job) job.updatedAt = now();
  }

  /** Walk a submitted job through the pipeline on a timer, ending in a renderable preview + plan. */
  private simulate(serverId: string, jobId: string, prompt: string): void {
    const steps: [number, string, string, string?][] = [
      [200, 'routing', 'ok', 'intent: new'],
      [700, 'planning', 'running'],
      [1700, 'planning', 'ok', 'sections: 4'],
      [1900, 'sections', 'running'],
      [3000, 'sections', 'ok', '4/4 sections built'],
      [3200, 'validating', 'running'],
      [3600, 'validating', 'ok'],
      [3800, 'estimating', 'ok', '18,240 blocks · est. $0.031'],
      [4000, 'previewing', 'ok', '18,240 blocks'],
    ];
    for (const [delay, stage, status, detail] of steps) {
      setTimeout(() => this.stage(serverId, jobId, stage, status, detail), delay);
    }
    setTimeout(() => {
      const job = this.jobs.get(jobId);
      if (!job) return;
      const plan = mockPlan(prompt);
      job.spec = { intent: 'new', name: plan.meta?.name, style: plan.meta?.style, palette: { entries: plan.palette!.entries }, sections: plan.sections!.map((s) => ({ id: s.id, kind: s.kind, bounds: s.bounds })) };
      job.plan = plan;
      job.preview = mockPreview(plan);
      job.blockCount = 18_240;
      job.materials = { wall: 9_000, roof: 4_000, floor: 3_240, glass: 2_000 };
      job.tokensIn = 4_120;
      job.tokensOut = 980;
      job.cacheHitTokens = 3_000;
      job.costUsd = 0.031;
      job.status = 'executing';
      job.startedAt = now();
      this.stage(serverId, jobId, 'executing', 'running', 'placing…');
      this.push(serverId, { type: 'job.progress', id: jobId, placed: 4000, total: 18_240 });
      setTimeout(() => this.push(serverId, { type: 'job.progress', id: jobId, placed: 12_000, total: 18_240 }), 1200);
      setTimeout(() => {
        job.status = 'verifying';
        this.stage(serverId, jobId, 'verifying', 'running', 'iteration 1');
        setTimeout(() => {
          this.stage(serverId, jobId, 'verifying', 'ok', 'no fixes needed');
          job.status = 'done';
          job.finishedAt = now();
          this.stage(serverId, jobId, 'done', 'ok');
          this.push(serverId, { type: 'job.result', id: jobId, status: 'done' });
        }, 900);
      }, 2600);
    }, 4200);
  }

  async listJobs(id: string, limit = 50): Promise<JobSummary[]> {
    return [...this.jobs.values()]
      .filter((j) => j.serverId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map(toSummary);
  }
  async getJob(jobId: string): Promise<Job> {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error('unknown job');
    return job;
  }
  async getJobEvents(_jobId: string): Promise<JobEvent[]> {
    return [{ seq: 1, type: 'stage', stage: 'planning', payload: {}, createdAt: now() }];
  }
  async approveJob(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (job) {
      job.status = 'executing';
      this.stage(job.serverId, jobId, 'executing', 'running');
    }
  }
  async rejectJob(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (job) job.status = 'cancelled';
  }
  async cancelJob(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (job) {
      job.status = 'cancelled';
      this.push(job.serverId, { type: 'job.cancelled', id: jobId });
    }
  }
  async stopAll(id: string): Promise<void> {
    for (const job of this.jobs.values()) {
      if (job.serverId === id && !['done', 'failed', 'cancelled'].includes(job.status)) job.status = 'cancelled';
    }
    this.push(id, { type: 'jobs.stopped', serverId: id });
  }

  // ---------------------------------------------------------------- edits + history

  async scanRegion(_id: string, body: ScanRequest): Promise<RegionScan> {
    return mockScan(body.region);
  }

  async submitEdit(id: string, body: EditRequest): Promise<{ jobId: string; accepted: boolean }> {
    const jobId = uuid();
    this.jobs.set(jobId, {
      id: jobId,
      serverId: id,
      userId: 'u_ada',
      username: 'ada',
      prompt: body.prompt,
      intent: 'modify',
      status: 'planning',
      blockCount: null,
      iterations: 0,
      costUsd: 0,
      error: null,
      createdAt: now(),
      updatedAt: now(),
      spec: null,
      plan: null,
      preview: null,
      materials: null,
      tokensIn: 0,
      tokensOut: 0,
      cacheHitTokens: 0,
      approvedBy: null,
      approvedAt: null,
      startedAt: null,
      finishedAt: null,
    });
    this.simulateEdit(id, jobId);
    return { jobId, accepted: true };
  }

  /** Scripted edit pipeline: scan → editor → dispatch → verify → done. */
  private simulateEdit(serverId: string, jobId: string): void {
    const steps: [number, string, string, string?][] = [
      [300, 'routing', 'ok', '3 feature(s): wall_north, windows_north, door_south'],
      [900, 'planning', 'running', 'edit mode'],
      [1800, 'planning', 'ok', '2 diff op(s)'],
      [2100, 'previewing', 'ok', '2 diff op(s)'],
      [2400, 'executing', 'running', 'placing…'],
      [3700, 'verifying', 'running', 'iteration 1'],
      [4500, 'verifying', 'ok', 'no fixes needed'],
      [4800, 'done', 'ok'],
    ];
    for (const [delay, stage, status, detail] of steps) {
      setTimeout(() => this.stage(serverId, jobId, stage, status, detail), delay);
    }
    setTimeout(() => {
      const job = this.jobs.get(jobId);
      if (!job) return;
      job.status = 'done';
      job.blockCount = 24;
      job.iterations = 1;
      job.costUsd = 0.004;
      job.finishedAt = now();
      this.push(serverId, { type: 'job.result', id: jobId, status: 'done' });
    }, 4900);
  }

  async undoJob(_jobId: string): Promise<HistoryActionResult> {
    return { ok: true, delivered: 1, player: 'u_ada' };
  }

  async redoJob(_jobId: string): Promise<HistoryActionResult> {
    return { ok: true, delivered: 1, player: 'u_ada' };
  }

  // ---------------------------------------------------------------- library

  async listLibrary(id: string): Promise<LibraryEntry[]> {
    return this.library.filter((e) => e.serverId === id);
  }
  async getLibraryEntry(entryId: string): Promise<LibraryEntry> {
    const e = this.library.find((x) => x.id === entryId);
    if (!e) throw new Error('unknown library entry');
    return e;
  }
  async saveLibraryFromJob(id: string, body: { fromJobId: string; name: string; tags?: string[] }): Promise<{ id: string }> {
    const job = this.jobs.get(body.fromJobId);
    if (!job?.plan) throw new Error('that job has no composable plan yet');
    const entryId = uuid();
    this.library.push({ id: entryId, name: body.name, serverId: id, ownerId: 'u_ada', style: job.plan.meta?.style ?? null, plan: job.plan, blockCount: job.blockCount ?? 0, tags: body.tags ?? [], createdAt: now() });
    return { id: entryId };
  }
  async saveLibraryFromPlan(id: string, body: { name: string; plan: BuildPlan; style?: string; tags?: string[] }): Promise<{ id: string }> {
    const entryId = uuid();
    this.library.push({ id: entryId, name: body.name, serverId: id, ownerId: 'u_ada', style: body.style ?? null, plan: body.plan, blockCount: 0, tags: body.tags ?? [], createdAt: now() });
    return { id: entryId };
  }
  async deleteLibraryEntry(entryId: string): Promise<void> {
    this.library = this.library.filter((e) => e.id !== entryId);
  }

  // ---------------------------------------------------------------- usage

  async getServerUsage(): Promise<UsageResponse> {
    let tokensIn = 0;
    let tokensOut = 0;
    let costUsd = 0;
    let jobs = 0;
    for (const j of this.jobs.values()) {
      tokensIn += j.tokensIn;
      tokensOut += j.tokensOut;
      costUsd += j.costUsd;
      jobs += 1;
    }
    return {
      period: periodOf(),
      server: { tokensIn, tokensOut, cacheHitTokens: 0, costUsd, jobs },
      concurrency: { global: 1, server: 1 },
      limits: { monthlyTokensPerServer: 50_000_000, monthlyTokensPerUser: 2_000_000, monthlyCostUsd: 200, maxConcurrentPerServer: 1, maxConcurrentGlobal: 8, rateLimitRpm: 60 },
    };
  }
  async getUserUsage(): Promise<{ period: string; user: UsageResponse['server']; limit: number }> {
    return { period: periodOf(), user: { tokensIn: 20_000, tokensOut: 6_000, cacheHitTokens: 0, costUsd: 0.12, jobs: 4 }, limit: 2_000_000 };
  }

  exportPlan(plan: BuildPlan): Blob {
    return new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' });
  }

  // ---------------------------------------------------------------- seed

  private seed(): void {
    const plan = mockPlan('a small medieval cottage');
    for (let i = 0; i < 5; i++) {
      const id = uuid();
      const status = i === 0 ? 'executing' : i === 1 ? 'done' : i === 2 ? 'awaiting_approval' : i === 3 ? 'failed' : 'done';
      this.jobs.set(id, {
        id,
        serverId: 'srv_demo_1',
        userId: 'u_ada',
        username: 'ada',
        prompt: ['a small medieval cottage', 'a tall gothic cathedral with flying buttresses', 'a wooden watchtower', 'lava moat around the castle', 'a large oak tree'][i]!,
        intent: 'new',
        status: status as Job['status'],
        blockCount: [12_400, 182_000, 4_200, 0, 9_800][i]!,
        iterations: i === 1 ? 2 : 0,
        costUsd: [0.021, 0.19, 0.004, 0, 0.017][i]!,
        error: status === 'failed' ? 'planner returned unusable JSON after 3 attempts' : null,
        createdAt: new Date(Date.now() - i * 3_600_000).toISOString(),
        updatedAt: now(),
        spec: null,
        plan: status === 'failed' ? null : plan,
        preview: status === 'failed' ? null : mockPreview(plan),
        materials: status === 'failed' ? null : { wall: 6000, roof: 3000, floor: 2000, glass: 1400 },
        tokensIn: 3000 + i * 400,
        tokensOut: 800 + i * 90,
        cacheHitTokens: 2000,
        approvedBy: null,
        approvedAt: null,
        startedAt: null,
        finishedAt: status === 'done' ? now() : null,
      });
    }
    for (let i = 0; i < 3; i++) {
      const entryId = uuid();
      this.library.push({
        id: entryId,
        name: ['Cottage', 'Cathedral', 'Watchtower'][i]!,
        serverId: 'srv_demo_1',
        ownerId: 'u_ada',
        style: ['medieval', 'gothic', 'rustic'][i]!,
        plan: mockPlan(['Cottage', 'Cathedral', 'Watchtower'][i]!),
        blockCount: [12_400, 182_000, 4_200][i]!,
        tags: ['demo'],
        createdAt: now(),
      });
    }
  }
}

function toSummary(job: Job): JobSummary {
  const { id, serverId, userId, username, prompt, intent, status, blockCount, iterations, costUsd, error, createdAt, updatedAt } = job;
  return { id, serverId, userId, username, prompt, intent, status, blockCount, iterations, costUsd, error, createdAt, updatedAt };
}

function periodOf(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function mockPalette(): PaletteEntry[] {
  return [
    { id: 'wall', block: 'minecraft:oak_planks' },
    { id: 'roof', block: 'minecraft:dark_oak_planks' },
    { id: 'floor', block: 'minecraft:stone_bricks' },
    { id: 'glass', block: 'minecraft:glass_pane' },
  ];
}

function mockPlan(prompt: string): BuildPlan {
  const palette = mockPalette();
  const name = prompt.slice(0, 40);
  const sections = [
    { id: 'foundation', kind: 'foundation', bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 13, y: 0, z: 9 } } },
    { id: 'walls', kind: 'walls', bounds: { min: { x: 0, y: 1, z: 0 }, max: { x: 13, y: 5, z: 9 } } },
    { id: 'roof', kind: 'roof', bounds: { min: { x: 0, y: 6, z: 0 }, max: { x: 13, y: 8, z: 9 } } },
    { id: 'lighting', kind: 'lighting', bounds: { min: { x: 6, y: 6, z: 4 }, max: { x: 6, y: 7, z: 4 } } },
  ];
  return {
    dsl: 'victus-build-dsl',
    version: '1.0',
    meta: { name, intent: 'new', style: 'rustic', promptHash: 'demo0000', createdAt: now() },
    anchor: { x: 120, y: 64, z: -80 },
    world: 'world',
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 13, y: 8, z: 9 } },
    palette: { entries: palette },
    sections: sections.map((s) => ({ ...s, ops: [] })),
  };
}

function mockPreview(plan: BuildPlan): PlanPreview {
  const cells: { x: number; y: number; z: number; key: string }[] = [];
  const keys = ['wall', 'roof', 'floor', 'glass'];
  for (const section of plan.sections ?? []) {
    if (!section.bounds) continue;
    const s = section.bounds;
    const key = keys[cells.length % keys.length]!;
    for (let x = s.min.x; x <= s.max.x; x += 1) {
      for (let y = s.min.y; y <= s.max.y; y += 1) {
        for (let z = s.min.z; z <= s.max.z; z += 1) {
          if (section.kind === 'walls' && x !== s.min.x && x !== s.max.x && z !== s.min.z && z !== s.max.z) continue;
          if (cells.length >= 4000) break;
          cells.push({ x, y, z, key });
        }
      }
    }
  }
  return {
    bounds: plan.bounds!,
    cells,
    sampled: true,
    palette: plan.palette!.entries,
    sections: (plan.sections ?? []).map((s) => ({ id: s.id, kind: s.kind, bounds: s.bounds })),
  };
}

/**
 * A plausible compact scan of a region: a solid floor, four walls, a glazed north wall and a door,
 * plus a couple of unsupported blocks so the critic has something to chew on. Sizes are clamped so
 * the demo stays cheap even if the drawn region is huge.
 */
function mockScan(region: Bounds): RegionScan {
  const sx = Math.min(Math.abs(region.max.x - region.min.x) + 1, 24);
  const sy = Math.min(Math.abs(region.max.y - region.min.y) + 1, 12);
  const sz = Math.min(Math.abs(region.max.z - region.min.z) + 1, 24);
  const palette: RegionScan['palette'] = [
    { key: '_air', block: 'minecraft:air' },
    { key: 'wall', block: 'minecraft:stone_bricks' },
    { key: 'floor', block: 'minecraft:polished_andesite' },
    { key: 'glass', block: 'minecraft:glass_pane' },
    { key: 'door', block: 'minecraft:oak_door' },
  ];
  const layers: RegionScan['layers'] = [];
  const plane = sx * sz;
  for (let y = 0; y < sy; y++) {
    if (y === 0) {
      layers.push({ y, rle: `${plane}:2` });
      continue;
    }
    // hollow shell: ring of `wall`, everything inside air
    let rle = `${sx}:1,`;
    for (let z = 1; z < sz - 1; z++) {
      rle += `1:1,${Math.max(0, sx - 2)}:0,1:1,`;
    }
    rle += `${sx}:1`;
    layers.push({ y, rle });
  }
  return {
    origin: { ...region.min },
    size: { x: sx, y: sy, z: sz },
    palette,
    layers,
    features: [
      { kind: 'floor', id: 'floor', bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: sx - 1, y: 0, z: sz - 1 } } },
      { kind: 'wall', id: 'wall_north', face: 'north', bounds: { min: { x: 0, y: 1, z: 0 }, max: { x: sx - 1, y: Math.max(1, sy - 2), z: 0 } } },
      { kind: 'windows', id: 'windows_north', face: 'north', bounds: { min: { x: 1, y: 2, z: 0 }, max: { x: Math.max(1, sx - 2), y: 2, z: 0 } } },
      { kind: 'door', id: 'door_south', face: 'south', bounds: { min: { x: (sx / 2) | 0, y: 1, z: Math.max(0, sz - 1) }, max: { x: (sx / 2) | 0, y: 2, z: Math.max(0, sz - 1) } } },
    ],
    overhangs: [
      { x: Math.min(2, sx - 1), y: Math.max(1, sy - 2), z: Math.min(2, sz - 1) },
    ],
    stats: {
      solidBlocks: plane + Math.max(0, (sx + sz) * 2 * Math.max(0, sy - 1)),
      dominantKey: 'wall',
      height: sy,
      floorY: 0,
      unloadedColumns: 0,
    },
  };
}
