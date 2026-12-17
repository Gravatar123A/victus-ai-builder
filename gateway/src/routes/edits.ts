import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePanelUser, requireBuilderPermission } from '../auth/panelAuth.js';
import type { JobService } from '../jobs/service.js';
import type { Hub } from '../ws/hub.js';
import { recordAudit } from '../store/repositories.js';
import { badRequest } from '../errors.js';
import type { Bounds, Palette } from '../dsl/types.js';

export interface EditRouteDeps {
  hub: Hub;
  jobService: JobService;
}

const Vec3 = z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int() });
const BoundsZ = z.object({ min: Vec3, max: Vec3 });
const PaletteZ = z
  .object({
    name: z.string().optional(),
    entries: z.array(z.object({ id: z.string(), block: z.string() }).passthrough()),
  })
  .passthrough();

const RegionBody = z.object({
  world: z.string().optional(),
  region: BoundsZ,
  palette: PaletteZ.optional(),
});

const EditBody = z.object({
  prompt: z.string().min(1).max(4000),
  world: z.string().optional(),
  region: BoundsZ,
  palette: PaletteZ.optional(),
  /** AI provider id (openrouter or regolo). Defaults to openrouter. */
  provider: z.string().trim().max(32).optional(),
});

/**
 * Milestone 5 edit surface: scan a live region, run a targeted diff edit against it, and dispatch
 * undo/redo to the plugin. All dispatch goes through the outbound plugin socket — the gateway never
 * dials the game server.
 */
export async function registerEditRoutes(app: FastifyInstance, deps: EditRouteDeps): Promise<void> {
  const view = { preHandler: [requirePanelUser] };
  const edit = { preHandler: [requireBuilderPermission('edit')] };
  const undo = { preHandler: [requireBuilderPermission('undo')] };

  // Scan a region into the compact palette-indexed form the editor/critic consume.
  app.post('/api/v1/servers/:id/scan', view, async (req) => {
    const { id } = req.params as { id: string };
    const parsed = RegionBody.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest('invalid scan body', parsed.error.issues);
    }
    const scan = await deps.jobService.requestRegionScan(
      id,
      parsed.data.region as Bounds,
      (parsed.data.palette as Palette | undefined) ?? null,
      parsed.data.world ?? '',
    );
    return { scan };
  });

  // Submit a targeted diff edit. The gateway scans `region`, runs the editor, and dispatches ops.
  app.post('/api/v1/servers/:id/edit', edit, async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = EditBody.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest('invalid edit body', parsed.error.issues);
    }
    const user = req.panelUser!;
    const result = await deps.jobService.submitEdit({
      serverId: id,
      userId: user.sub,
      username: user.username ?? null,
      prompt: parsed.data.prompt,
      world: parsed.data.world,
      region: parsed.data.region as Bounds,
      palette: parsed.data.palette as Palette | undefined,
      provider: parsed.data.provider,
      rateKey: `user:${user.sub}`,
    });
    await recordAudit({ actorType: 'panel_user', actorId: user.sub, action: 'job.edit', serverId: id, jobId: result.jobId });
    reply.code(202);
    return result;
  });

  app.post('/api/v1/jobs/:jobId/undo', undo, async (req) => {
    const { jobId } = req.params as { jobId: string };
    const result = await deps.jobService.historyAction(jobId, 'undo');
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser!.sub, action: 'job.undo', jobId });
    return { ok: true, ...result };
  });

  app.post('/api/v1/jobs/:jobId/redo', undo, async (req) => {
    const { jobId } = req.params as { jobId: string };
    const result = await deps.jobService.historyAction(jobId, 'redo');
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser!.sub, action: 'job.redo', jobId });
    return { ok: true, ...result };
  });
}
