import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePanelUser, requireBuilderPermission } from '../auth/panelAuth.js';
import type { JobService } from '../jobs/service.js';
import type { Hub } from '../ws/hub.js';
import { getJob, listJobEvents, listJobs, recordAudit, upsertServer } from '../store/repositories.js';
import { badRequest, notFound } from '../errors.js';

export interface JobRouteDeps {
  hub: Hub;
  jobService: JobService;
}

const Vec3 = z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int() });

const SubmitBody = z.object({
  prompt: z.string().min(1).max(4000),
  world: z.string().optional(),
  anchor: Vec3.optional(),
  /** Continue/expand an earlier job: its plan is fed to the planner as context. */
  continueFrom: z.string().optional(),
  /** AI provider id (openrouter or regolo). Defaults to openrouter. */
  provider: z.string().trim().max(32).optional(),
});

/** Job submission, inspection, approval and control. */
export async function registerJobRoutes(app: FastifyInstance, deps: JobRouteDeps): Promise<void> {
  const view = { preHandler: [requirePanelUser] };
  const build = { preHandler: [requireBuilderPermission('build')] };
  const admin = { preHandler: [requireBuilderPermission('admin')] };

  app.post('/api/v1/servers/:id/jobs', build, async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = SubmitBody.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest('invalid job body', parsed.error.issues);
    }
    const user = req.panelUser!;
    if (parsed.data.continueFrom) {
      const parent = await getJob(parsed.data.continueFrom);
      if (!parent || parent.serverId !== id) throw badRequest('continue target must belong to this server');
    }
    // Self-heal registration: a panel user can submit before the tab's ensure call (or before the
    // plugin is installed), and `jobs` has a FK to `servers`.
    await upsertServer({ id });
    const result = await deps.jobService.submitBuild({
      serverId: id,
      userId: user.sub,
      username: user.username ?? null,
      prompt: parsed.data.prompt,
      world: parsed.data.world,
      anchor: parsed.data.anchor,
      continueFrom: parsed.data.continueFrom ?? null,
      provider: parsed.data.provider,
      rateKey: `user:${user.sub}`,
    });
    await recordAudit({ actorType: 'panel_user', actorId: user.sub, action: 'job.submit', serverId: id, jobId: result.jobId });
    reply.code(202);
    return result;
  });

  app.get('/api/v1/servers/:id/jobs', view, async (req) => {
    const { id } = req.params as { id: string };
    const limit = Math.min(200, Number((req.query as Record<string, unknown>).limit ?? 50) || 50);
    const jobs = await listJobs(id, limit);
    return { jobs: jobs.map(summarize) };
  });

  app.get('/api/v1/jobs/:jobId', view, async (req) => {
    const { jobId } = req.params as { jobId: string };
    const job = await getJob(jobId);
    if (!job) {
      throw notFound('unknown job');
    }
    return { job };
  });

  app.get('/api/v1/jobs/:jobId/events', view, async (req) => {
    const { jobId } = req.params as { jobId: string };
    const after = Number((req.query as Record<string, unknown>).after ?? 0) || 0;
    const events = await listJobEvents(jobId, after);
    return { events };
  });

  app.post('/api/v1/jobs/:jobId/approve', admin, async (req) => {
    const { jobId } = req.params as { jobId: string };
    await deps.jobService.approve(jobId, req.panelUser!.sub);
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser!.sub, action: 'job.approve', jobId });
    return { ok: true };
  });

  app.post('/api/v1/jobs/:jobId/reject', admin, async (req) => {
    const { jobId } = req.params as { jobId: string };
    await deps.jobService.reject(jobId, req.panelUser!.sub);
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser!.sub, action: 'job.reject', jobId });
    return { ok: true };
  });

  app.post('/api/v1/jobs/:jobId/cancel', build, async (req) => {
    const { jobId } = req.params as { jobId: string };
    const job = await getJob(jobId);
    if (!job) {
      throw notFound('unknown job');
    }
    const user = req.panelUser!;
    const own = job.userId === user.sub;
    if (!own && !user.isRootAdmin && !(user.permissions ?? []).includes('admin')) {
      throw badRequest('you can only cancel your own jobs');
    }
    await deps.jobService.cancel(jobId);
    return { ok: true };
  });

  app.post('/api/v1/servers/:id/stop', admin, async (req) => {
    const { id } = req.params as { id: string };
    await deps.jobService.stopAll(id);
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser!.sub, action: 'jobs.stop_all', serverId: id });
    return { ok: true };
  });
}

function summarize(job: Awaited<ReturnType<typeof getJob>>) {
  if (!job) {
    return null;
  }
  return {
    id: job.id,
    serverId: job.serverId,
    userId: job.userId,
    username: job.username,
    prompt: job.prompt,
    intent: job.intent,
    status: job.status,
    blockCount: job.blockCount,
    iterations: job.iterations,
    costUsd: job.costUsd,
    error: job.error,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}
