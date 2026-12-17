import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Config } from '../config.js';
import { addUsage, emptyUsage, type Usage } from '../ai/types.js';
import { costOf } from '../quotas/cost.js';
import { recordUsage, checkQuota, periodOf } from '../quotas/usage.js';
import { acquireConcurrency, checkRate, type ConcurrencyLease } from '../quotas/limiter.js';
import type { Hub } from '../ws/hub.js';
import type { Agents } from '../pipeline/agents.js';
import type { Orchestrator } from '../pipeline/orchestrator.js';
import type { EmitFn, StageEvent } from '../pipeline/events.js';
import { buildPlanPreview } from '../dsl/preview.js';
import { estimateBlocks } from '../dsl/estimate.js';
import { editContextFromScan, featureSummary, isRegionScan, relativeBounds, type RegionScan } from '../dsl/scan.js';
import { priorPlanContext } from '../dsl/context.js';
import { hashPrompt } from '../dsl/compose.js';
import type { Bounds, BuildOp, BuildPlan, Palette, Vec3 } from '../dsl/types.js';
import {
  addJobUsage,
  appendJobEvent,
  createJob,
  decideApproval,
  getJob,
  savePlan,
  savePreview,
  saveSpec,
  setIterations,
  setJobIntent,
  updateJobStatus,
  type JobRow,
} from '../store/repositories.js';
import { badRequest, failedJob, quotaExceeded, GatewayError } from '../errors.js';

export interface JobProviderRuntime {
  agents: Agents;
  orchestrator: Orchestrator;
}

export interface JobServiceDeps {
  config: Config;
  orchestrator: Orchestrator;
  agents: Agents;
  hub: Hub;
  logger: Logger;
  /** Selectable AI providers (openrouter, regolo). Defaults to the primary orchestrator/agents. */
  providers?: Record<string, JobProviderRuntime>;
}

interface JobSeed {
  jobId: string;
  serverId: string;
  userId: string | null;
  username: string | null;
  prompt: string;
  world: string;
  anchor: Vec3;
  lease: ConcurrencyLease | null;
  parentId: string | null;
  kind: 'build' | 'edit';
  provider: string;
}

interface PreparedJob extends JobSeed {
  plan: BuildPlan;
  iterations: number;
  /** The latest scan of this job's placed region, when one was reported. */
  scan?: RegionScan | null;
}

interface PendingScan {
  serverId: string;
  resolve: (scan: RegionScan) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface HistoryResult {
  delivered: number;
  player: string;
  blocks: number;
}

interface PendingHistory {
  serverId: string;
  player: string;
  resolve: (result: HistoryResult) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export interface SubmitResult {
  jobId: string;
  accepted: boolean;
  reason?: string;
}

export interface EditSubmitInput {
  serverId: string;
  userId?: string | null;
  username?: string | null;
  prompt: string;
  world?: string;
  /** Absolute box to edit. Required unless a pre-fetched `scan` is supplied. */
  region?: Bounds;
  /** Optional palette keys to seed the scan with (keeps the build's own vocabulary). */
  palette?: Palette;
  /** A scan the caller already has (e.g. captured from a previous job). */
  scan?: RegionScan;
  /** AI provider id (openrouter or regolo). Defaults to openrouter. */
  provider?: string;
  rateKey: string;
}

/**
 * Owns the lifecycle of a build: quota/rate/concurrency admission, running the pipeline, dispatching
 * the plan to the plugin, handling progress/result messages, the verify/critic loop, usage roll-up
 * and cancellation. One instance per gateway process; jobs are serialised per server by the lease.
 */
export class JobService {
  private readonly prepared = new Map<string, PreparedJob>();
  /** fixJobId → parentId, so critic fix jobs route back to their parent. */
  private readonly fixParents = new Map<string, string>();
  /** In-flight `region.request` round-trips, keyed by request id. */
  private readonly pendingScans = new Map<string, PendingScan>();
  private readonly pendingHistory = new Map<string, PendingHistory>();
  private readonly running = new Map<string, { serverId: string; controller: AbortController; lease: ConcurrencyLease }>();

  constructor(private readonly deps: JobServiceDeps) {}

  // ------------------------------------------------------------------ admission + submit

  async submitBuild(input: {
    serverId: string;
    userId?: string | null;
    username?: string | null;
    prompt: string;
    world?: string;
    anchor?: Vec3;
    /** Continue/expand an earlier build: its plan is fed to the planner as context. */
    continueFrom?: string | null;
    /** AI provider id (openrouter or regolo). Defaults to openrouter. */
    provider?: string;
    rateKey: string;
  }): Promise<SubmitResult> {
    const { config } = this.deps;
    if (!input.prompt?.trim()) {
      throw badRequest('prompt is required');
    }
    const provider = this.runtime(input.provider).id;
    const rate = await checkRate(input.rateKey, config.quotas.rateLimitRpm);
    if (!rate.allowed) {
      throw quotaExceeded('rate limit exceeded; slow down', { resetSeconds: rate.resetSeconds });
    }
    const quota = await checkQuota({
      userId: input.userId ?? null,
      serverId: input.serverId,
      monthlyTokensPerUser: config.quotas.monthlyTokensPerUser,
      monthlyTokensPerServer: config.quotas.monthlyTokensPerServer,
      monthlyCostUsd: config.quotas.monthlyCostUsd,
    });
    if (!quota.allowed) {
      throw quotaExceeded(quota.reason ?? 'quota exceeded', quota);
    }

    const lease = await acquireConcurrency(input.serverId, {
      perServer: config.quotas.maxConcurrentPerServer,
      global: config.quotas.maxConcurrentGlobal,
    });
    if (!lease) {
      throw quotaExceeded('this server already has the maximum number of concurrent jobs');
    }

    const jobId = randomUUID();
    try {
      await createJob({
        id: jobId,
        serverId: input.serverId,
        userId: input.userId ?? null,
        username: input.username ?? null,
        prompt: input.prompt,
      });
    } catch (err) {
      await lease.release();
      throw err;
    }
    this.running.set(jobId, { serverId: input.serverId, controller: new AbortController(), lease });

    // Run asynchronously; the caller gets the job id immediately and follows it over WS/REST.
    void this.runBuild({
      jobId,
      serverId: input.serverId,
      userId: input.userId ?? null,
      username: input.username ?? null,
      prompt: input.prompt,
      world: input.world ?? '',
      anchor: input.anchor ?? { x: 0, y: 0, z: 0 },
      lease,
      parentId: input.continueFrom ?? null,
      kind: 'build',
      provider,
    });

    return { jobId, accepted: true };
  }

  private async runBuild(input: JobSeed): Promise<void> {
    const { hub, logger } = this.deps;
    const signal = this.running.get(input.jobId)?.controller.signal;
    const emit = this.emitter(input.serverId, input.jobId);
    try {
      await updateJobStatus(input.jobId, 'planning');
      let context = '';
      if (input.parentId) {
        const parent = await getJob(input.parentId).catch(() => null);
        if (parent?.plan) {
          context = priorPlanContext(parent.plan);
          emit({ type: 'stage', stage: 'planning', status: 'info', detail: `continuing from ${input.parentId}` });
        } else {
          emit({ type: 'stage', stage: 'planning', status: 'warning', detail: 'continue target not found; planning fresh' });
        }
      }
      signal?.throwIfAborted();
      const output = await this.runtime(input.provider).orchestrator.runBuild({
        jobId: input.jobId,
        prompt: input.prompt,
        anchor: input.anchor,
        world: input.world,
        userId: input.userId ?? undefined,
        emit,
        context,
        signal,
      });
      signal?.throwIfAborted();
      await saveSpec(input.jobId, output.spec);
      const preview = buildPlanPreview(output.plan);
      await savePlan(input.jobId, output.plan, output.estimate.blocks, output.estimate.materials);
      await savePreview(input.jobId, preview);
      signal?.throwIfAborted();

      const prepared: PreparedJob = {
        ...input,
        plan: output.plan,
        iterations: 0,
      };
      this.prepared.set(input.jobId, prepared);

      emit({
        type: 'stage',
        stage: 'previewing',
        status: 'ok',
        detail: `${output.estimate.blocks.toLocaleString()} blocks`,
        data: { preview, estimate: output.estimate, costUsd: output.costUsd },
      });

      if (output.needsApproval) {
        await updateJobStatus(input.jobId, 'awaiting_approval');
        emit({ type: 'stage', stage: 'awaiting_approval', status: 'warning', detail: 'admin approval required' });
        hub.relayJobEvent(input.serverId, { type: 'job.awaiting_approval', id: input.jobId });
        return;
      }
      await this.dispatch(input.serverId, prepared);
    } catch (err) {
      if (signal?.aborted) return;
      await this.fail(input.jobId, input.serverId, err, input.lease);
    }
  }

  // ------------------------------------------------------------------ edit mode + scans

  /**
   * Submit a targeted edit against a real region. The gateway asks the plugin for a fresh compact
   * scan of `region`, runs the editor agent, and dispatches the resulting diff ops back as
   * `edit.apply`. Admission (rate/quota/concurrency) mirrors {@link submitBuild}.
   */
  async submitEdit(input: EditSubmitInput): Promise<SubmitResult> {
    const { config } = this.deps;
    if (!input.prompt?.trim()) {
      throw badRequest('prompt is required');
    }
    if (!input.scan && !input.region) {
      throw badRequest('region (or a pre-fetched scan) is required');
    }
    const provider = this.runtime(input.provider).id;
    const rate = await checkRate(input.rateKey, config.quotas.rateLimitRpm);
    if (!rate.allowed) {
      throw quotaExceeded('rate limit exceeded; slow down', { resetSeconds: rate.resetSeconds });
    }
    const quota = await checkQuota({
      userId: input.userId ?? null,
      serverId: input.serverId,
      monthlyTokensPerUser: config.quotas.monthlyTokensPerUser,
      monthlyTokensPerServer: config.quotas.monthlyTokensPerServer,
      monthlyCostUsd: config.quotas.monthlyCostUsd,
    });
    if (!quota.allowed) {
      throw quotaExceeded(quota.reason ?? 'quota exceeded', quota);
    }
    const lease = await acquireConcurrency(input.serverId, {
      perServer: config.quotas.maxConcurrentPerServer,
      global: config.quotas.maxConcurrentGlobal,
    });
    if (!lease) {
      throw quotaExceeded('this server already has the maximum number of concurrent jobs');
    }

    const jobId = randomUUID();
    try {
      await createJob({
        id: jobId,
        serverId: input.serverId,
        userId: input.userId ?? null,
        username: input.username ?? null,
        prompt: input.prompt,
      });
      await setJobIntent(jobId, 'modify');
    } catch (err) {
      await lease.release();
      throw err;
    }
    this.running.set(jobId, { serverId: input.serverId, controller: new AbortController(), lease });

    const anchor = input.scan?.origin ?? input.region?.min ?? { x: 0, y: 0, z: 0 };
    void this.runEditJob(
      {
        jobId,
        serverId: input.serverId,
        userId: input.userId ?? null,
        username: input.username ?? null,
        prompt: input.prompt,
        world: input.world ?? '',
        anchor,
        lease,
        parentId: null,
        kind: 'edit',
        provider,
      },
      { scan: input.scan, region: input.region, palette: input.palette },
    );
    return { jobId, accepted: true };
  }

  private async runEditJob(
    seed: JobSeed,
    source: { scan?: RegionScan; region?: Bounds; palette?: Palette },
  ): Promise<void> {
    const { hub, logger } = this.deps;
    const signal = this.running.get(seed.jobId)?.controller.signal;
    const emit = this.emitter(seed.serverId, seed.jobId);
    try {
      await updateJobStatus(seed.jobId, 'planning');

      let scan = source.scan ?? null;
      if (!scan) {
        if (!source.region) {
          throw badRequest('region (or a pre-fetched scan) is required');
        }
        emit({ type: 'stage', stage: 'routing', status: 'running', detail: 'scanning region' });
        scan = await this.requestRegionScan(seed.serverId, source.region, source.palette ?? null, seed.world);
        emit({ type: 'stage', stage: 'routing', status: 'ok', detail: featureSummary(scan) });
      }

      const ctx = editContextFromScan(scan);
      signal?.throwIfAborted();
      const out = await this.runtime(seed.provider).orchestrator.runEdit({
        jobId: seed.jobId,
        prompt: seed.prompt,
        region: ctx.region,
        palette: ctx.palette,
        features: ctx.features,
        layerSlices: ctx.layerSlices,
        userId: seed.userId ?? undefined,
        emit,
        signal,
      });
      signal?.throwIfAborted();

      const editPlan: BuildPlan = {
        dsl: 'victus-build-dsl',
        version: '1.0',
        meta: { name: 'edit', intent: 'modify', promptHash: hashPrompt(seed.prompt) },
        anchor: scan.origin,
        ...(seed.world ? { world: seed.world } : {}),
        bounds: relativeBounds(scan),
        palette: ctx.palette,
        ops: out.ops,
      };
      const estimate = estimateBlocks(editPlan, this.deps.config.behaviour.maxBlocksPerJob);
      await savePlan(seed.jobId, editPlan, estimate.blocks, estimate.materials);
      await savePreview(seed.jobId, buildPlanPreview(editPlan));
      signal?.throwIfAborted();

      const prepared: PreparedJob = { ...seed, plan: editPlan, iterations: 0, scan };
      this.prepared.set(seed.jobId, prepared);

      emit({
        type: 'stage',
        stage: 'previewing',
        status: 'ok',
        detail: `${out.ops.length} diff op(s)`,
        data: { ops: out.ops.length, targets: out.targets, notes: out.notes, costUsd: out.costUsd },
      });

      await updateJobStatus(seed.jobId, 'executing');
      signal?.throwIfAborted();
      const delivered = hub.sendToServer(seed.serverId, {
        type: 'edit.apply',
        id: seed.jobId,
        prompt: seed.prompt,
        player: seed.userId,
        name: seed.username,
        world: seed.world,
        anchor: scan.origin,
        bounds: relativeBounds(scan),
        palette: ctx.palette,
        ops: out.ops,
      });
      if (delivered === 0) {
        await this.fail(seed.jobId, seed.serverId, new GatewayError('plugin_offline', 'the game server is not connected'), seed.lease);
        return;
      }
      emit({ type: 'stage', stage: 'executing', status: 'running' });
      logger.info({ jobId: seed.jobId, serverId: seed.serverId, ops: out.ops.length }, 'edit dispatched to plugin');
    } catch (err) {
      if (signal?.aborted) return;
      await this.fail(seed.jobId, seed.serverId, err, seed.lease);
    }
  }

  /**
   * Ask the plugin to scan a region and wait for `region.result`. Rejects on timeout or when the
   * server is offline, so callers fail cleanly instead of hanging.
   */
  async requestRegionScan(serverId: string, region: Bounds, palette: Palette | null, world: string): Promise<RegionScan> {
    const requestId = randomUUID();
    const timeoutMs = this.deps.config.behaviour.regionScanTimeoutMs;
    return new Promise<RegionScan>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingScans.delete(requestId);
        reject(failedJob('timed out waiting for the region scan'));
      }, timeoutMs);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
      this.pendingScans.set(requestId, { serverId, resolve, reject, timer });
      const delivered = this.deps.hub.sendToServer(serverId, { type: 'region.request', id: requestId, world, region, palette });
      if (delivered === 0) {
        clearTimeout(timer);
        this.pendingScans.delete(requestId);
        reject(new GatewayError('plugin_offline', 'the game server is not connected'));
      }
    });
  }

  private onRegionResult(serverId: string, msg: Record<string, unknown>): void {
    const id = typeof msg.id === 'string' ? msg.id : '';
    const pending = this.pendingScans.get(id);
    if (!pending || pending.serverId !== serverId) {
      return;
    }
    clearTimeout(pending.timer);
    this.pendingScans.delete(id);
    if (msg.ok === true && isRegionScan(msg.scan)) {
      pending.resolve(msg.scan);
      return;
    }
    pending.reject(failedJob(typeof msg.error === 'string' ? msg.error : 'region scan failed'));
  }

  /** Undo or redo a job's placement on the plugin, on behalf of the job's owner. */
  async historyAction(jobId: string, action: 'undo' | 'redo'): Promise<HistoryResult> {
    const job = await getJob(jobId);
    if (!job) {
      throw badRequest('unknown job');
    }
    if (!job.userId) {
      throw badRequest('this job has no owner to undo');
    }
    const requestId = randomUUID();
    const player = job.userId;
    return new Promise<HistoryResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingHistory.delete(requestId);
        reject(failedJob(`Timed out waiting for the game server to confirm ${action}`));
      }, this.deps.config.behaviour.regionScanTimeoutMs);
      timer.unref?.();
      this.pendingHistory.set(requestId, { serverId: job.serverId, player, resolve, reject, timer });
      const delivered = this.deps.hub.sendToServer(job.serverId, {
        type: `history.${action}`, id: requestId, jobId, player, world: job.plan?.world ?? '',
      });
      if (delivered === 0) {
        clearTimeout(timer);
        this.pendingHistory.delete(requestId);
        reject(new GatewayError('plugin_offline', 'the game server is not connected'));
      }
    });
  }

  private onHistoryResult(serverId: string, msg: Record<string, unknown>): void {
    const id = typeof msg.id === 'string' ? msg.id : '';
    const pending = this.pendingHistory.get(id);
    if (!pending || pending.serverId !== serverId) return;
    clearTimeout(pending.timer);
    this.pendingHistory.delete(id);
    if (msg.ok !== true) {
      pending.reject(failedJob(typeof msg.error === 'string' ? msg.error : 'History operation failed'));
      return;
    }
    pending.resolve({ delivered: 1, player: pending.player, blocks: typeof msg.blocks === 'number' ? msg.blocks : 0 });
  }

  // ------------------------------------------------------------------ approval + dispatch

  async approve(jobId: string, byUserId: string): Promise<void> {
    const job = await getJob(jobId);
    if (!job) {
      throw badRequest('unknown job');
    }
    if (job.status !== 'awaiting_approval') {
      throw badRequest(`job is not awaiting approval (status: ${job.status})`);
    }
    await decideApproval(jobId, byUserId, true);
    const prepared = this.prepared.get(jobId);
    if (!prepared) {
      throw badRequest('job plan is no longer in memory; resubmit');
    }
    await this.dispatch(prepared.serverId, prepared);
  }

  async reject(jobId: string, byUserId: string): Promise<void> {
    const prepared = this.prepared.get(jobId);
    if (!prepared) throw badRequest('job plan is no longer in memory; resubmit');
    this.running.get(jobId)?.controller.abort();
    await decideApproval(jobId, byUserId, false);
    await this.release(jobId);
    this.deps.hub.relayJobEvent(prepared?.serverId ?? '', { type: 'job.rejected', id: jobId });
  }

  private async dispatch(serverId: string, prepared: PreparedJob): Promise<void> {
    const { hub, logger } = this.deps;
    const signal = this.running.get(prepared.jobId)?.controller.signal;
    signal?.throwIfAborted();
    await updateJobStatus(prepared.jobId, 'executing');
    signal?.throwIfAborted();
    const delivered = hub.sendToServer(serverId, {
      type: 'plan.apply',
      id: prepared.jobId,
      prompt: prepared.prompt,
      player: prepared.userId,
      name: prepared.username,
      world: prepared.world,
      plan: prepared.plan,
    });
    if (delivered === 0) {
      await this.fail(prepared.jobId, serverId, new GatewayError('plugin_offline', 'the game server is not connected'), prepared.lease);
      return;
    }
    this.emitter(serverId, prepared.jobId)({ type: 'stage', stage: 'executing', status: 'running' });
    logger.info({ jobId: prepared.jobId, serverId }, 'plan dispatched to plugin');
  }

  async cancel(jobId: string): Promise<void> {
    const job = await getJob(jobId);
    if (!job) {
      throw badRequest('unknown job');
    }
    if (['done', 'failed', 'cancelled'].includes(job.status)) {
      throw badRequest('this job has already finished');
    }
    this.running.get(jobId)?.controller.abort();
    this.deps.hub.sendToServer(job.serverId, { type: 'job.cancel', id: jobId });
    await updateJobStatus(jobId, 'cancelled');
    await this.release(jobId);
    this.deps.hub.relayJobEvent(job.serverId, { type: 'job.cancelled', id: jobId });
  }

  /** Global "stop all jobs" for a server. */
  async stopAll(serverId: string): Promise<void> {
    for (const [jobId, running] of this.running) {
      if (running.serverId !== serverId) continue;
      running.controller.abort();
      this.deps.hub.sendToServer(serverId, { type: 'job.cancel', id: jobId });
      await updateJobStatus(jobId, 'cancelled');
      await this.release(jobId);
      this.deps.hub.relayJobEvent(serverId, { type: 'job.cancelled', id: jobId });
    }
    this.deps.hub.sendToServer(serverId, { type: 'stop_all' });
    this.deps.hub.relayJobEvent(serverId, { type: 'jobs.stopped', serverId });
  }

  // ------------------------------------------------------------------ inbound from plugin

  async onServerMessage(serverId: string, msg: Record<string, unknown>): Promise<void> {
    const type = typeof msg.type === 'string' ? msg.type : '';
    const jobId = typeof msg.id === 'string' ? msg.id : '';
    switch (type) {
      case 'job.accepted': {
        const job = await getJob(jobId);
        if (job?.serverId === serverId && !['done', 'failed', 'cancelled'].includes(job.status)) {
          await updateJobStatus(jobId, 'executing');
        }
        break;
      }
      case 'job.progress':
        this.deps.hub.relayJobEvent(serverId, { type: 'job.progress', ...msg });
        break;
      case 'job.result':
        await this.onJobResult(serverId, jobId, msg);
        break;
      case 'region.result':
        this.onRegionResult(serverId, msg);
        break;
      case 'history.result':
        this.onHistoryResult(serverId, msg);
        this.deps.hub.relayJobEvent(serverId, { type: 'history.result', ...msg });
        break;
      case 'pong':
      case 'heartbeat':
      case 'hello':
        break;
      default:
        this.deps.logger.debug({ type }, 'ignoring plugin message');
    }
  }

  private async onJobResult(serverId: string, jobId: string, msg: Record<string, unknown>): Promise<void> {
    const status = typeof msg.status === 'string' ? msg.status : 'done';
    const parentId = this.fixParents.get(jobId) ?? jobId;
    const stored = await getJob(parentId);
    if (!stored || stored.serverId !== serverId || ['done', 'failed', 'cancelled'].includes(stored.status)) return;
    const prepared = this.prepared.get(parentId);
    const signal = this.running.get(parentId)?.controller.signal;

    if (status === 'failed' || status === 'cancelled') {
      await updateJobStatus(parentId, status === 'failed' ? 'failed' : 'cancelled', typeof msg.error === 'string' ? msg.error : null);
      await this.release(parentId);
      this.deps.hub.relayJobEvent(serverId, { type: 'job.result', id: parentId, status, error: msg.error });
      return;
    }

    // success: attribute usage for the whole logical job now that it is executed.
    if (prepared) {
      const scan = isRegionScan(msg.scan) ? msg.scan : null;
      if (scan) {
        prepared.scan = scan;
      }
      const canVerify =
        this.deps.config.behaviour.autofixIterations > 0 &&
        prepared.iterations < this.deps.config.behaviour.autofixIterations;
      if (canVerify && scan) {
        try {
          const emitted = await this.runCritic(prepared, scan);
          if (emitted) return; // a fix was dispatched, or cancellation stopped verification
        } catch (err) {
          // Placement already succeeded. A provider outage during critique must not strand its lease.
          this.emitter(serverId, parentId)({ type: 'stage', stage: 'verifying', status: 'warning', detail: 'Build placed; automatic verification could not complete.' });
          this.deps.logger.warn({ err, jobId: parentId }, 'post-build verification failed');
        }
      }
    }
    if (signal?.aborted) return;
    await updateJobStatus(parentId, 'done');
    await this.release(parentId);
    this.deps.hub.relayJobEvent(serverId, { type: 'job.result', id: parentId, status: 'done' });
  }

  /** Ask the critic for fix ops; returns true when a fix job was dispatched. */
  private async runCritic(prepared: PreparedJob, scan: RegionScan): Promise<boolean> {
    const signal = this.running.get(prepared.jobId)?.controller.signal;
    const emit = this.emitter(prepared.serverId, prepared.jobId);
    emit({ type: 'stage', stage: 'verifying', status: 'running', detail: `iteration ${prepared.iterations + 1}` });
    const plan = prepared.plan;
    const bounds = relativeBounds(scan);
    const result = await this.runtime(prepared.provider).agents.critique(
      bounds,
      plan.palette ?? { entries: [] },
      scan.overhangs,
      scan,
      prepared.iterations + 1,
      this.deps.config.behaviour.autofixIterations,
      { userId: prepared.userId ?? undefined, signal },
    );
    if (signal?.aborted) return true; // cancelled: no fix dispatch or success transition
    await addJobUsage(prepared.jobId, result.usage, costOf(result.usage, this.deps.config.pricing));
    prepared.iterations += 1;
    await setIterations(prepared.jobId, prepared.iterations);

    const fixOps = result.value?.fix_ops ?? [];
    if (!fixOps.length) {
      emit({ type: 'stage', stage: 'verifying', status: 'ok', detail: 'no fixes needed' });
      return false;
    }
    await updateJobStatus(prepared.jobId, 'verifying');
    const fixId = `${prepared.jobId}-fix${prepared.iterations}`;
    this.fixParents.set(fixId, prepared.jobId);
    const fixPlan: BuildPlan = {
      dsl: 'victus-build-dsl',
      version: '1.0',
      anchor: scan.origin,
      ...(plan.world ? { world: plan.world } : {}),
      palette: plan.palette,
      bounds: relativeBounds(scan),
      ops: fixOps as BuildOp[],
    };
    const delivered = this.deps.hub.sendToServer(prepared.serverId, {
      type: 'plan.apply',
      id: fixId,
      prompt: prepared.prompt,
      player: prepared.userId,
      name: prepared.username,
      world: prepared.world,
      plan: fixPlan,
    });
    if (delivered === 0) {
      emit({ type: 'stage', stage: 'verifying', status: 'warning', detail: 'plugin offline; fixes not dispatched' });
      return false;
    }
    emit({ type: 'stage', stage: 'verifying', status: 'info', detail: `${fixOps.length} fix op(s) dispatched` });
    return true;
  }

  private runtime(provider?: string | null): { id: string; agents: Agents; orchestrator: Orchestrator } {
    const id = (provider || 'openrouter').trim().toLowerCase();
    const configured = this.deps.providers?.[id];
    if (configured) return { id, ...configured };
    if (id === 'openrouter') {
      return { id, agents: this.deps.agents, orchestrator: this.deps.orchestrator };
    }
    throw badRequest(`AI provider "${id}" is not configured`);
  }

  private async release(jobId: string): Promise<void> {
    const prepared = this.prepared.get(jobId);
    const running = this.running.get(jobId);
    // Remove ownership before awaiting Redis so duplicate terminal messages cannot double-release.
    this.running.delete(jobId);
    this.prepared.delete(jobId);
    for (const [fixId, parentId] of this.fixParents) {
      if (parentId === jobId) this.fixParents.delete(fixId);
    }
    const lease = running?.lease ?? prepared?.lease;
    if (lease) {
      await lease.release();
    }
  }

  private async fail(jobId: string, serverId: string, err: unknown, lease: ConcurrencyLease | null): Promise<void> {
    const message = err instanceof Error ? err.message : String(err);
    this.deps.logger.error({ err, jobId }, 'job failed');
    await updateJobStatus(jobId, 'failed', message).catch(() => undefined);
    if (lease) {
      await lease.release();
    }
    this.prepared.delete(jobId);
    this.running.delete(jobId);
    this.deps.hub.relayJobEvent(serverId, { type: 'job.result', id: jobId, status: 'failed', error: message });
  }

  /** Emit callback: persists the stage, updates the panel, and nudges the plugin. */
  private emitter(serverId: string, jobId: string): EmitFn {
    const signal = this.running.get(jobId)?.controller.signal;
    return (event: StageEvent) => {
      if (signal?.aborted) return;
      this.deps.hub.relayJobEvent(serverId, { id: jobId, ...event });
      void appendJobEvent(jobId, 'stage', event.stage, event).catch(() => undefined);
      if (event.stage === 'executing') {
        this.deps.hub.sendToServer(serverId, { type: 'job.stage', id: jobId, stage: event.stage, status: event.status });
      }
    };
  }

  /** Diagnostics for the panel's live view. */
  activeJobIds(): string[] {
    return [...this.prepared.keys()];
  }

  usageFor(job: JobRow): { tokens: number; costUsd: number } {
    return { tokens: job.tokensIn + job.tokensOut, costUsd: job.costUsd };
  }

  currentPeriod(): string {
    return periodOf();
  }

  /** Test/introspection hook: force usage roll-up (normally done by the plugin result). */
  async rollupUsage(jobId: string, usage: Usage = emptyUsage()): Promise<void> {
    const prepared = this.prepared.get(jobId);
    if (prepared) {
      await recordUsage({ userId: prepared.userId, serverId: prepared.serverId, usage, costUsd: costOf(usage, this.deps.config.pricing) });
    }
  }
}

export function mergeUsage(a: Usage, b: Usage): Usage {
  return addUsage(a, b);
}
