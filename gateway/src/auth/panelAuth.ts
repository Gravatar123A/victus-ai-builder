import type { FastifyReply, FastifyRequest } from 'fastify';
import { unauthorized, forbidden } from '../errors.js';
import { getJob, getLibraryEntry } from '../store/repositories.js';

/** Claims the panel puts in the gateway JWT. Kept minimal — the panel is the source of truth. */
export interface PanelClaims {
  sub: string; // panel user id
  /** Session tokens are bound to the server whose egg and permissions the panel checked. */
  serverId?: string;
  username?: string;
  isRootAdmin?: boolean;
  permissions?: string[];
}

declare module 'fastify' {
  interface FastifyRequest {
    panelUser?: PanelClaims;
  }
}

const BUILDER_PERMISSIONS = ['view', 'build', 'edit', 'undo', 'admin'] as const;
export type BuilderPermission = (typeof BUILDER_PERMISSIONS)[number];

/** Verify the gateway JWT (registered by @fastify/jwt) and attach the claims to the request. */
export async function requirePanelUser(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  try {
    const payload = await req.jwtVerify<PanelClaims>();
    req.panelUser = payload;
  } catch {
    throw unauthorized('missing or invalid panel session');
  }
  const user = req.panelUser!;
  if (!user.serverId && !user.isRootAdmin) {
    throw forbidden('reload AI Builder to obtain a server-scoped panel session');
  }
  const params = req.params as { id?: string; jobId?: string; entryId?: string; userId?: string };
  if (params.id) assertServerScope(user, params.id);
  if (params.jobId) {
    const job = await getJob(params.jobId);
    if (job) assertServerScope(user, job.serverId);
  }
  if (params.entryId) {
    const entry = await getLibraryEntry(params.entryId);
    if (entry?.serverId) assertServerScope(user, entry.serverId);
    else if (entry && user.serverId) throw forbidden('this panel session cannot access that library entry');
  }
  if (params.userId && params.userId !== user.sub && (user.serverId || !user.isRootAdmin)) {
    throw forbidden('this panel session cannot access another user');
  }
  if (req.routeOptions.url === '/api/v1/servers' && req.method === 'POST') {
    const id = (req.body as { id?: unknown } | null)?.id;
    if (typeof id === 'string') assertServerScope(user, id);
  }
}

export function assertServerScope(user: PanelClaims, serverId: string): void {
  if (user.serverId ? user.serverId !== serverId : !user.isRootAdmin) {
    throw forbidden('this panel session cannot access that server');
  }
}

/** Map the panel's permission model onto the builder permissions the plugin understands. */
export function hasBuilderPermission(req: FastifyRequest, permission: BuilderPermission): boolean {
  const user = req.panelUser;
  if (!user) {
    return false;
  }
  if (user.isRootAdmin) {
    return true;
  }
  const perms = user.permissions ?? [];
  // `admin` implies everything; otherwise require the exact granular permission.
  return perms.includes('admin') || perms.includes(permission);
}

export function assertBuilderPermission(req: FastifyRequest, permission: BuilderPermission): void {
  if (!hasBuilderPermission(req, permission)) {
    throw forbidden(`missing '${permission}' permission`);
  }
}

/** A hook factory for routes that need a specific builder permission. */
export function requireBuilderPermission(permission: BuilderPermission) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await requirePanelUser(req, reply);
    assertBuilderPermission(req, permission);
  };
}
