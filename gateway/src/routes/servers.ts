import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePanelUser, requireBuilderPermission } from '../auth/panelAuth.js';
import { generateServerToken, hashToken, encryptSecret } from '../auth/crypto.js';
import type { Config } from '../config.js';
import {
  createServerToken,
  getServer,
  listServerTokens,
  listServers,
  revokeServerTokens,
  setServerByoKey,
  setServerDisabled,
  upsertServer,
} from '../store/repositories.js';
import { recordAudit } from '../store/repositories.js';
import { badRequest, notFound } from '../errors.js';
import type { Hub } from '../ws/hub.js';

export interface ServerRouteDeps {
  config: Config;
  hub: Hub;
}

const CreateServerBody = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  ownerUserId: z.string().optional(),
});

/**
 * Panel-facing server + token management. Tokens are created here and shown once; the plugin is then
 * configured with them (the panel writes `gateway.token` into the server's config).
 */
export async function registerServerRoutes(app: FastifyInstance, deps: ServerRouteDeps): Promise<void> {
  const requireView = { preHandler: [requirePanelUser] };
  const requireAdmin = { preHandler: [requireBuilderPermission('admin')] };

  app.get('/api/v1/servers', requireView, async (req) => {
    if (req.panelUser?.serverId) {
      const server = await getServer(req.panelUser.serverId);
      return { servers: server ? [server] : [] };
    }
    const owner = (req.panelUser?.isRootAdmin ? undefined : req.panelUser?.sub) ?? undefined;
    const servers = await listServers(owner);
    return { servers };
  });

  app.post('/api/v1/servers', requireAdmin, async (req, reply) => {
    const parsed = CreateServerBody.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest('invalid server body', parsed.error.issues);
    }
    await upsertServer(parsed.data);
    const token = await issueToken(parsed.data.id, 'initial');
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser?.sub, action: 'server.create', serverId: parsed.data.id });
    reply.code(201);
    return { server: parsed.data, token };
  });

  // Idempotent registration without issuing a token — the panel calls this when the AI Builder tab
  // opens, so the server exists before the first build (jobs have a FK to `servers`).
  app.put('/api/v1/servers/:id', requireAdmin, async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({
      name: z.string().max(255).optional(),
      ownerUserId: z.string().max(64).optional(),
    }).safeParse(req.body ?? {});
    if (!body.success) {
      throw badRequest('invalid server body', body.error.issues);
    }
    await upsertServer({ id, name: body.data.name, ownerUserId: body.data.ownerUserId });
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser?.sub, action: 'server.ensure', serverId: id });
    return { ok: true };
  });

  app.get('/api/v1/servers/:id', requireView, async (req) => {
    const { id } = req.params as { id: string };
    const server = await getServer(id);
    if (!server) {
      throw notFound('unknown server');
    }
    return { server, connected: deps.hub.isServerConnected(id) };
  });

  app.put('/api/v1/servers/:id/disabled', requireAdmin, async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ disabled: z.boolean() }).safeParse(req.body);
    if (!body.success) {
      throw badRequest('expected { disabled: boolean }');
    }
    await setServerDisabled(id, body.data.disabled);
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser?.sub, action: body.data.disabled ? 'server.disable' : 'server.enable', serverId: id });
    return { ok: true };
  });

  app.post('/api/v1/servers/:id/tokens', requireAdmin, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z.object({ label: z.string().optional(), revokeExisting: z.boolean().optional() }).safeParse(req.body ?? {});
    const server = await getServer(id);
    if (!server) {
      throw notFound('unknown server');
    }
    if (body.success && body.data.revokeExisting) {
      await revokeServerTokens(id);
    }
    const token = await issueToken(id, body.success ? body.data.label ?? '' : '');
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser?.sub, action: 'server.token.rotate', serverId: id });
    reply.code(201);
    return { token };
  });

  app.get('/api/v1/servers/:id/tokens', requireAdmin, async (req) => {
    const { id } = req.params as { id: string };
    const tokens = await listServerTokens(id);
    // Never return the hash; only metadata.
    return { tokens: tokens.map((t) => ({ id: t.id, label: t.label, createdAt: t.createdAt, revokedAt: t.revokedAt, lastSeenAt: t.lastSeenAt })) };
  });

  app.put('/api/v1/servers/:id/ai-key', requireAdmin, async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ apiKey: z.string().nullable() }).safeParse(req.body);
    if (!body.success) {
      throw badRequest('expected { apiKey: string|null }');
    }
    if (body.data.apiKey === null) {
      await setServerByoKey(id, null);
    } else {
      // Encrypt at rest with a key derived from the panel secret; the plaintext is never stored.
      await setServerByoKey(id, encryptSecret(deps.config.secrets.panelShared, body.data.apiKey));
    }
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser?.sub, action: 'server.ai_key.set', serverId: id, detail: { cleared: body.data.apiKey === null } });
    return { ok: true };
  });

  // Ask a connected plugin to re-read config.yml and re-derive its services (no restart). The
  // plugin already handles the `config.reload` gateway message (see docs/plugin-gateway-protocol.md).
  app.post('/api/v1/servers/:id/config/reload', requireAdmin, async (req) => {
    const { id } = req.params as { id: string };
    const delivered = deps.hub.sendToServer(id, { type: 'config.reload' });
    await recordAudit({ actorType: 'panel_user', actorId: req.panelUser?.sub, action: 'server.config.reload', serverId: id });
    return { delivered };
  });
}

async function issueToken(serverId: string, label: string): Promise<{ token: string; label: string }> {
  const token = generateServerToken();
  await createServerToken(serverId, hashToken(token), label);
  return { token, label };
}
