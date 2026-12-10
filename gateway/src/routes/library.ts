import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { requirePanelUser, requireBuilderPermission } from '../auth/panelAuth.js';
import {
  createLibraryEntry,
  deleteLibraryEntry,
  getJob,
  getLibraryEntry,
  listLibrary,
  recordAudit,
} from '../store/repositories.js';
import { badRequest, notFound } from '../errors.js';

const Vec3 = z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int() });

const CreateFromJob = z.object({ fromJobId: z.string().min(1), name: z.string().min(1), tags: z.array(z.string()).optional() });
const CreateFromPlan = z.object({
  name: z.string().min(1),
  plan: z.record(z.unknown()),
  style: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

/** Saved builds / named stamps: the build library and gallery. */
export async function registerLibraryRoutes(app: FastifyInstance): Promise<void> {
  const view = { preHandler: [requirePanelUser] };
  const build = { preHandler: [requireBuilderPermission('build')] };

  app.get('/api/v1/servers/:id/library', view, async (req) => {
    const { id } = req.params as { id: string };
    return { entries: await listLibrary(id) };
  });

  app.get('/api/v1/library/:entryId', view, async (req) => {
    const { entryId } = req.params as { entryId: string };
    const entry = await getLibraryEntry(entryId);
    if (!entry) {
      throw notFound('unknown library entry');
    }
    return { entry };
  });

  app.post('/api/v1/servers/:id/library', build, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as Record<string, unknown>;
    const fromJob = CreateFromJob.safeParse(body);
    if (fromJob.success) {
      const job = await getJob(fromJob.data.fromJobId);
      if (!job?.plan || job.serverId !== id) {
        throw badRequest('that job has no composable plan yet');
      }
      const entryId = randomUUID();
      await createLibraryEntry({
        id: entryId,
        name: fromJob.data.name,
        serverId: id,
        ownerId: req.panelUser!.sub,
        style: job.plan.meta?.style ?? null,
        plan: job.plan,
        blockCount: job.blockCount ?? 0,
        tags: fromJob.data.tags,
      });
      await recordAudit({ actorType: 'panel_user', actorId: req.panelUser!.sub, action: 'library.save', serverId: id });
      reply.code(201);
      return { id: entryId };
    }
    const fromPlan = CreateFromPlan.safeParse(body);
    if (!fromPlan.success) {
      throw badRequest('provide either { fromJobId, name } or { name, plan }');
    }
    const entryId = randomUUID();
    await createLibraryEntry({
      id: entryId,
      name: fromPlan.data.name,
      serverId: id,
      ownerId: req.panelUser!.sub,
      style: fromPlan.data.style ?? null,
      plan: fromPlan.data.plan as never,
      tags: fromPlan.data.tags,
    });
    reply.code(201);
    return { id: entryId };
  });

  app.delete('/api/v1/library/:entryId', build, async (req) => {
    const { entryId } = req.params as { entryId: string };
    await deleteLibraryEntry(entryId);
    return { ok: true };
  });
}

// Referenced so the import is not flagged when only the plan path is used in some builds.
void Vec3;
