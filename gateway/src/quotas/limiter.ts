import { getRedis } from '../store/redis.js';

/**
 * Redis-backed limits. All counters are Redis keys so the limits hold across gateway replicas.
 *  - rate: fixed 60-second windows per caller (server token or panel user);
 *  - concurrency: a lease per running job, bounded per server and globally.
 */

export interface RateDecision {
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
}

export async function checkRate(key: string, limitPerMinute: number): Promise<RateDecision> {
  if (limitPerMinute <= 0) {
    return { allowed: true, remaining: Number.POSITIVE_INFINITY, resetSeconds: 0 };
  }
  const redis = getRedis();
  const window = Math.floor(Date.now() / 60_000);
  const redisKey = `victus:rate:${key}:${window}`;
  const count = await redis.incr(redisKey);
  if (count === 1) {
    await redis.expire(redisKey, 61);
  }
  const remaining = Math.max(0, limitPerMinute - count);
  const resetSeconds = 60 - Math.floor((Date.now() % 60_000) / 1000);
  return { allowed: count <= limitPerMinute, remaining, resetSeconds };
}

export interface ConcurrencyLease {
  serverId: string;
  release: () => Promise<void>;
}

export interface ConcurrencyLimits {
  perServer: number;
  global: number;
}

const ACQUIRE_LUA = `
local globalKey = KEYS[1]
local serverKey = KEYS[2]
local globalLimit = tonumber(ARGV[1])
local serverLimit = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local global = tonumber(redis.call('GET', globalKey) or '0')
local server = tonumber(redis.call('GET', serverKey) or '0')
if global >= globalLimit then
  return {0, global, server, 'global'}
end
if server >= serverLimit then
  return {0, global, server, 'server'}
end
redis.call('INCR', globalKey)
redis.call('INCR', serverKey)
redis.call('PEXPIRE', globalKey, ttl)
redis.call('PEXPIRE', serverKey, ttl)
return {1, global + 1, server + 1, ''}
`;

/**
 * Try to acquire a concurrency slot. The lease carries a TTL so a crashed worker cannot leak a slot
 * forever; a healthy worker refreshes it and releases on completion.
 */
export async function acquireConcurrency(
  serverId: string,
  limits: ConcurrencyLimits,
  ttlMs = 30 * 60 * 1000,
): Promise<ConcurrencyLease | null> {
  const redis = getRedis();
  const globalKey = 'victus:conc:global';
  const serverKey = `victus:conc:server:${serverId}`;
  const result = (await redis.eval(
    ACQUIRE_LUA,
    2,
    globalKey,
    serverKey,
    String(limits.global),
    String(limits.perServer),
    String(ttlMs),
  )) as [number, number, number, string];
  if (result[0] !== 1) {
    return null;
  }
  let released = false;
  return {
    serverId,
    release: async () => {
      if (released) {
        return;
      }
      released = true;
      await redis
        .multi()
        .decr(globalKey)
        .decr(serverKey)
        .exec();
    },
  };
}

/** Current concurrency counters, for the panel's live capacity display. */
export async function concurrencySnapshot(serverId: string): Promise<{ global: number; server: number }> {
  const redis = getRedis();
  const [g, s] = await redis.mget('victus:conc:global', `victus:conc:server:${serverId}`);
  return { global: Number(g ?? 0), server: Number(s ?? 0) };
}
