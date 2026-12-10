import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { buildApp } from './app.js';
import { initDb, closeDb } from './store/pg.js';
import { initRedis, initSubscriber, closeRedis } from './store/redis.js';
import { migrate } from './store/migrate.js';
import { hashStaticPrefixes, PromptLibrary } from './ai/prompts.js';

async function main(): Promise<void> {
  const config = loadConfig();

  // Boot dependencies.
  initDb(config.databaseUrl);
  initRedis(config.redisUrl);
  initSubscriber(config.redisUrl);
  await migrate(config.databaseUrl);

  // Log the static-prefix hash so a prompt change shows up in the logs (guards prefix-cache drift).
  try {
    const lib = new PromptLibrary(PromptLibrary.defaultDir());
    const hash = hashStaticPrefixes(lib, [
      { name: 'planner', version: 'v1' },
      { name: 'section-builder', version: 'v1' },
      { name: 'editor', version: 'v1' },
      { name: 'critic', version: 'v1' },
      { name: 'json-repair', version: 'v1' },
    ]);
    logger.info({ staticPrefixHash: hash }, 'prompt static prefixes hashed');
  } catch (err) {
    logger.warn({ err }, 'could not hash prompt prefixes');
  }

  const { app } = await buildApp({ config });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'shutting down gateway');
    await app.close();
    await Promise.allSettled([closeRedis(), closeDb()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.http.host, port: config.http.port });
  logger.info({ port: config.http.port }, 'Victus AI Gateway listening');
}

main().catch((err) => {
  logger.error({ err }, 'gateway failed to start');
  process.exit(1);
});
