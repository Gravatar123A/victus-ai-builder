import type { FastifyRequest } from 'fastify';
import { hashToken } from './crypto.js';
import { findTokenByHash, getServer, touchToken, upsertServer } from '../store/repositories.js';
import { logger } from '../logger.js';

export interface ServerAuth {
  serverId: string;
  tokenId: number;
}

/** Extract the per-server token from the Authorization header, a dedicated header, or the query. */
export function extractServerToken(req: FastifyRequest): string | null {
  const auth = req.headers['authorization'];
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  const header = req.headers['x-victus-token'];
  if (typeof header === 'string' && header.length) {
    return header;
  }
  const query = (req.query as Record<string, unknown> | undefined)?.token;
  return typeof query === 'string' && query.length ? query : null;
}

/**
 * Verify a presented token: it must exist, not be revoked, belong to a known, enabled server. On
 * success the token's `last_seen_at` is refreshed and the server row is upserted (so a server that
 * connects before the panel has synced still exists).
 */
export async function authenticateServerToken(token: string): Promise<ServerAuth | null> {
  const tokenHash = hashToken(token);
  const row = await findTokenByHash(tokenHash);
  if (!row) {
    return null;
  }
  if (row.revokedAt) {
    logger.warn({ serverId: row.serverId }, 'rejected revoked server token');
    return null;
  }
  const server = await getServer(row.serverId);
  if (!server) {
    await upsertServer({ id: row.serverId });
  } else if (server.disabled) {
    logger.warn({ serverId: row.serverId }, 'rejected token for disabled server');
    return null;
  }
  await touchToken(row.id).catch(() => undefined);
  return { serverId: row.serverId, tokenId: row.id };
}
