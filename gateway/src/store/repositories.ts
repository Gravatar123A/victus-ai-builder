import { query, withTransaction } from './pg.js';
import type { BuildPlan, PlanSpec } from '../dsl/types.js';

/** Data-access layer. Thin wrappers over SQL so routes/pipeline never hand-write queries. */

// ---------------------------------------------------------------------------- servers

export interface ServerRow {
  id: string;
  name: string;
  ownerUserId: string | null;
  disabled: boolean;
  hasByoKey: boolean;
  createdAt: string;
}

export async function upsertServer(input: {
  id: string;
  name?: string;
  ownerUserId?: string | null;
}): Promise<void> {
  await query(
    `INSERT INTO servers (id, name, owner_user_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE SET name = COALESCE(NULLIF(EXCLUDED.name, ''), servers.name),
                                    owner_user_id = COALESCE(EXCLUDED.owner_user_id, servers.owner_user_id)`,
    [input.id, input.name ?? '', input.ownerUserId ?? null],
  );
}

export async function getServer(id: string): Promise<ServerRow | null> {
  const res = await query<ServerRow>(
    `SELECT id, name, owner_user_id AS "ownerUserId", disabled, (byo_key_enc IS NOT NULL) AS "hasByoKey",
            created_at AS "createdAt"
     FROM servers WHERE id = $1`,
    [id],
  );
  return res.rows[0] ?? null;
}

export async function listServers(ownerUserId?: string): Promise<ServerRow[]> {
  const res = ownerUserId
    ? await query<ServerRow>(
        `SELECT id, name, owner_user_id AS "ownerUserId", disabled, (byo_key_enc IS NOT NULL) AS "hasByoKey",
                created_at AS "createdAt"
         FROM servers WHERE owner_user_id = $1 ORDER BY name`,
        [ownerUserId],
      )
    : await query<ServerRow>(
        `SELECT id, name, owner_user_id AS "ownerUserId", disabled, (byo_key_enc IS NOT NULL) AS "hasByoKey",
                created_at AS "createdAt" FROM servers ORDER BY name`,
      );
  return res.rows;
}

export async function setServerDisabled(id: string, disabled: boolean): Promise<void> {
  await query(`UPDATE servers SET disabled = $2 WHERE id = $1`, [id, disabled]);
}

export async function setServerByoKey(id: string, enc: string | null): Promise<void> {
  await query(`UPDATE servers SET byo_key_enc = $2, byo_key_updated_at = now() WHERE id = $1`, [id, enc]);
}

export async function getServerByoKeyEnc(id: string): Promise<string | null> {
  const res = await query<{ enc: string | null }>(`SELECT byo_key_enc AS enc FROM servers WHERE id = $1`, [id]);
  return res.rows[0]?.enc ?? null;
}

// ---------------------------------------------------------------------------- server tokens

export interface TokenRow {
  id: number;
  serverId: string;
  tokenHash: string;
  label: string;
  createdAt: string;
  revokedAt: string | null;
  lastSeenAt: string | null;
}

export async function createServerToken(serverId: string, tokenHash: string, label = ''): Promise<number> {
  const res = await query<{ id: number }>(
    `INSERT INTO server_tokens (server_id, token_hash, label) VALUES ($1, $2, $3) RETURNING id`,
    [serverId, tokenHash, label],
  );
  return res.rows[0]!.id;
}

export async function revokeServerTokens(serverId: string): Promise<void> {
  await query(`UPDATE server_tokens SET revoked_at = now() WHERE server_id = $1 AND revoked_at IS NULL`, [serverId]);
}

export async function findTokenByHash(tokenHash: string): Promise<TokenRow | null> {
  const res = await query<TokenRow>(
    `SELECT id, server_id AS "serverId", token_hash AS "tokenHash", label, created_at AS "createdAt",
            revoked_at AS "revokedAt", last_seen_at AS "lastSeenAt"
     FROM server_tokens WHERE token_hash = $1`,
    [tokenHash],
  );
  return res.rows[0] ?? null;
}

export async function touchToken(id: number): Promise<void> {
  await query(`UPDATE server_tokens SET last_seen_at = now() WHERE id = $1`, [id]);
}

export async function listServerTokens(serverId: string): Promise<TokenRow[]> {
  const res = await query<TokenRow>(
    `SELECT id, server_id AS "serverId", token_hash AS "tokenHash", label, created_at AS "createdAt",
            revoked_at AS "revokedAt", last_seen_at AS "lastSeenAt"
     FROM server_tokens WHERE server_id = $1 ORDER BY created_at DESC`,
    [serverId],
  );
  return res.rows;
}

// ---------------------------------------------------------------------------- jobs

export type JobStatus =
  | 'queued'
  | 'planning'
  | 'awaiting_approval'
  | 'building'
  | 'validating'
  | 'previewing'
  | 'executing'
  | 'verifying'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface JobRow {
  id: string;
  serverId: string;
  userId: string | null;
  username: string | null;
  prompt: string;
  intent: string | null;
  status: JobStatus;
  spec: PlanSpec | null;
  plan: BuildPlan | null;
  preview: unknown;
  blockCount: number | null;
  materials: Record<string, number> | null;
  error: string | null;
  iterations: number;
  tokensIn: number;
  tokensOut: number;
  cacheHitTokens: number;
  costUsd: number;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export async function createJob(input: {
  id: string;
  serverId: string;
  userId?: string | null;
  username?: string | null;
  prompt: string;
}): Promise<void> {
  await query(
    `INSERT INTO jobs (id, server_id, user_id, username, prompt, status)
     VALUES ($1, $2, $3, $4, $5, 'queued')`,
    [input.id, input.serverId, input.userId ?? null, input.username ?? null, input.prompt],
  );
}

export async function getJob(id: string): Promise<JobRow | null> {
  const res = await query<JobRow>(
    `SELECT id, server_id AS "serverId", user_id AS "userId", username, prompt, intent, status,
            spec, plan, preview, block_count AS "blockCount", materials, error, iterations,
            tokens_in AS "tokensIn", tokens_out AS "tokensOut", cache_hit_tokens AS "cacheHitTokens",
            cost_usd::float8 AS "costUsd", approved_by AS "approvedBy", approved_at AS "approvedAt",
            created_at AS "createdAt", updated_at AS "updatedAt", started_at AS "startedAt", finished_at AS "finishedAt"
     FROM jobs WHERE id = $1`,
    [id],
  );
  return res.rows[0] ?? null;
}

export async function listJobs(serverId: string, limit = 50): Promise<JobRow[]> {
  const res = await query<JobRow>(
    `SELECT id, server_id AS "serverId", user_id AS "userId", username, prompt, intent, status,
            spec, plan, preview, block_count AS "blockCount", materials, error, iterations,
            tokens_in AS "tokensIn", tokens_out AS "tokensOut", cache_hit_tokens AS "cacheHitTokens",
            cost_usd::float8 AS "costUsd", approved_by AS "approvedBy", approved_at AS "approvedAt",
            created_at AS "createdAt", updated_at AS "updatedAt", started_at AS "startedAt", finished_at AS "finishedAt"
     FROM jobs WHERE server_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [serverId, limit],
  );
  return res.rows;
}

export async function updateJobStatus(id: string, status: JobStatus, error?: string | null): Promise<void> {
  await query(
    `UPDATE jobs SET status = $2, error = COALESCE($3, error), updated_at = now(),
       started_at = CASE WHEN $2 IN ('planning','building','executing') AND started_at IS NULL THEN now() ELSE started_at END,
       finished_at = CASE WHEN $2 IN ('done','failed','cancelled') THEN now() ELSE finished_at END
     WHERE id = $1`,
    [id, status, error ?? null],
  );
}

export async function saveSpec(id: string, spec: PlanSpec): Promise<void> {
  await query(`UPDATE jobs SET spec = $2, intent = $3, updated_at = now() WHERE id = $1`, [
    id,
    spec,
    spec.intent,
  ]);
}

export async function savePlan(id: string, plan: BuildPlan, blockCount: number, materials: Record<string, number>): Promise<void> {
  await query(
    `UPDATE jobs SET plan = $2, block_count = $3, materials = $4, updated_at = now() WHERE id = $1`,
    [id, plan, blockCount, materials],
  );
}

export async function savePreview(id: string, preview: unknown): Promise<void> {
  await query(`UPDATE jobs SET preview = $2, updated_at = now() WHERE id = $1`, [id, preview]);
}

export async function setIterations(id: string, iterations: number): Promise<void> {
  await query(`UPDATE jobs SET iterations = $2, updated_at = now() WHERE id = $1`, [id, iterations]);
}

export async function setJobIntent(id: string, intent: string): Promise<void> {
  await query(`UPDATE jobs SET intent = $2, updated_at = now() WHERE id = $1`, [id, intent]);
}

export async function decideApproval(id: string, approvedBy: string, approved: boolean): Promise<void> {
  await query(
    `UPDATE jobs SET status = $2, approved_by = $3, approved_at = now(), updated_at = now() WHERE id = $1`,
    [id, approved ? 'queued' : 'cancelled', approvedBy],
  );
}

export async function addJobUsage(
  id: string,
  usage: { totalTokens: number; completionTokens: number; cacheHitTokens: number },
  costUsd: number,
): Promise<void> {
  await query(
    `UPDATE jobs SET tokens_in = tokens_in + $2, tokens_out = tokens_out + $3,
       cache_hit_tokens = cache_hit_tokens + $4, cost_usd = cost_usd + $5, updated_at = now()
     WHERE id = $1`,
    [id, usage.totalTokens, usage.completionTokens, usage.cacheHitTokens, costUsd],
  );
}

export async function appendJobEvent(
  jobId: string,
  type: string,
  stage: string | null,
  payload: unknown,
): Promise<void> {
  await withTransaction(async (client) => {
    const seqRes = await client.query<{ next: number }>(
      `SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM job_events WHERE job_id = $1`,
      [jobId],
    );
    const seq = seqRes.rows[0]!.next;
    await client.query(
      `INSERT INTO job_events (job_id, seq, type, stage, payload) VALUES ($1, $2, $3, $4, $5)`,
      [jobId, seq, type, stage, payload ?? null],
    );
  });
}

export async function listJobEvents(jobId: string, afterSeq = 0): Promise<
  { seq: number; type: string; stage: string | null; payload: unknown; createdAt: string }[]
> {
  const res = await query<{ seq: number; type: string; stage: string | null; payload: unknown; createdAt: string }>(
    `SELECT seq, type, stage, payload, created_at AS "createdAt" FROM job_events
     WHERE job_id = $1 AND seq > $2 ORDER BY seq`,
    [jobId, afterSeq],
  );
  return res.rows;
}

// ---------------------------------------------------------------------------- audit

export async function recordAudit(entry: {
  actorType: 'server' | 'panel_user' | 'system';
  actorId?: string | null;
  action: string;
  serverId?: string | null;
  jobId?: string | null;
  detail?: unknown;
}): Promise<void> {
  await query(
    `INSERT INTO audit_log (actor_type, actor_id, action, server_id, job_id, detail)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [entry.actorType, entry.actorId ?? null, entry.action, entry.serverId ?? null, entry.jobId ?? null, entry.detail ?? null],
  );
}

// ---------------------------------------------------------------------------- library

export interface LibraryRow {
  id: string;
  name: string;
  serverId: string | null;
  ownerId: string | null;
  style: string | null;
  plan: BuildPlan;
  blockCount: number;
  tags: string[];
  createdAt: string;
}

export async function createLibraryEntry(entry: {
  id: string;
  name: string;
  serverId?: string | null;
  ownerId?: string | null;
  style?: string | null;
  plan: BuildPlan;
  blockCount?: number;
  tags?: string[];
}): Promise<void> {
  await query(
    `INSERT INTO library (id, name, server_id, owner_id, style, plan, block_count, tags)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [entry.id, entry.name, entry.serverId ?? null, entry.ownerId ?? null, entry.style ?? null, entry.plan, entry.blockCount ?? 0, entry.tags ?? []],
  );
}

export async function listLibrary(serverId?: string, limit = 100): Promise<LibraryRow[]> {
  const res = serverId
    ? await query<LibraryRow>(
        `SELECT id, name, server_id AS "serverId", owner_id AS "ownerId", style, plan, block_count AS "blockCount",
                tags, created_at AS "createdAt"
         FROM library WHERE server_id = $1 OR server_id IS NULL ORDER BY created_at DESC LIMIT $2`,
        [serverId, limit],
      )
    : await query<LibraryRow>(
        `SELECT id, name, server_id AS "serverId", owner_id AS "ownerId", style, plan, block_count AS "blockCount",
                tags, created_at AS "createdAt" FROM library ORDER BY created_at DESC LIMIT $1`,
        [limit],
      );
  return res.rows;
}

export async function getLibraryEntry(id: string): Promise<LibraryRow | null> {
  const res = await query<LibraryRow>(
    `SELECT id, name, server_id AS "serverId", owner_id AS "ownerId", style, plan, block_count AS "blockCount",
            tags, created_at AS "createdAt" FROM library WHERE id = $1`,
    [id],
  );
  return res.rows[0] ?? null;
}

export async function deleteLibraryEntry(id: string): Promise<void> {
  await query(`DELETE FROM library WHERE id = $1`, [id]);
}
