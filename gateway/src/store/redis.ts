import { Redis } from 'ioredis';
import { logger } from '../logger.js';

let client: Redis | undefined;
let subscriber: Redis | undefined;

export function initRedis(url: string): Redis {
  if (!client) {
    client = new Redis(url, { lazyConnect: false, maxRetriesPerRequest: 3 });
    client.on('error', (err) => logger.error({ err }, 'redis error'));
    client.on('connect', () => logger.info('redis connected'));
  }
  return client;
}

export function getRedis(): Redis {
  if (!client) {
    throw new Error('redis not initialised — call initRedis() first');
  }
  return client;
}

/** A dedicated connection for pub/sub (a subscribed client cannot issue normal commands). */
export function getSubscriber(): Redis {
  if (!subscriber) {
    throw new Error('redis subscriber not initialised — call initSubscriber() first');
  }
  return subscriber;
}

export function initSubscriber(url: string): Redis {
  if (!subscriber) {
    subscriber = new Redis(url, { maxRetriesPerRequest: null });
    subscriber.on('error', (err) => logger.error({ err }, 'redis subscriber error'));
  }
  return subscriber;
}

export async function closeRedis(): Promise<void> {
  await Promise.allSettled([client?.quit(), subscriber?.quit()]);
  client = undefined;
  subscriber = undefined;
}

export const channels = {
  jobEvents: (serverId: string) => `victus:jobs:${serverId}`,
  control: (serverId: string) => `victus:control:${serverId}`,
  anyJobEvent: 'victus:jobs:*',
} as const;
