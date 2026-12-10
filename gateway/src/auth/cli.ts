#!/usr/bin/env node
/**
 * Operator CLI. Three subcommands, all usable without the HTTP server running:
 *
 *   node dist/auth/cli.js token --server <id> [--label "initial"] [--revoke-existing]
 *   node dist/auth/cli.js jwt   --sub <userId> [--username <name>] [--admin] [--permissions view,build]
 *   node dist/auth/cli.js encrypt --value <plaintext>        (prints an at-rest blob for a BYO key)
 *
 * `token` needs DATABASE_URL. `jwt` needs PANEL_JWT_SECRET. `encrypt` needs PANEL_SHARED_SECRET.
 * Secrets are read from the environment, never from argv.
 */
import { loadConfig } from '../config.js';
import { initDb, closeDb } from '../store/pg.js';
import { createServerToken, getServer, revokeServerTokens, upsertServer } from '../store/repositories.js';
import { encryptSecret, generateServerToken, hashToken } from './crypto.js';
import { signPanelJwt, verifyPanelJwt } from './panelJwt.js';

interface Args {
  command: string;
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): Args {
  const [command = '', ...rest] = argv;
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i]!;
    if (!token.startsWith('--')) {
      continue;
    }
    const key = token.slice(2);
    const next = rest[i + 1];
    if (next && !next.startsWith('--')) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

async function cmdToken(flags: Args['flags']): Promise<void> {
  const serverId = String(flags.server ?? '');
  if (!serverId) {
    throw new Error('--server <id> is required');
  }
  const config = loadConfig();
  initDb(config.databaseUrl);
  try {
    const existing = await getServer(serverId);
    if (!existing) {
      await upsertServer({ id: serverId, name: typeof flags.name === 'string' ? flags.name : '' });
    }
    if (flags['revoke-existing']) {
      await revokeServerTokens(serverId);
    }
    const token = generateServerToken();
    const id = await createServerToken(serverId, hashToken(token), String(flags.label ?? ''));
    // The plaintext is printed exactly once; only its hash is stored.
    process.stdout.write(`server_token_id=${id}\nserver_id=${serverId}\ntoken=${token}\n`);
  } finally {
    await closeDb();
  }
}

function cmdJwt(flags: Args['flags']): void {
  const sub = String(flags.sub ?? '');
  if (!sub) {
    throw new Error('--sub <userId> is required');
  }
  const config = loadConfig();
  const permissions = typeof flags.permissions === 'string' ? flags.permissions.split(',').map((s) => s.trim()) : [];
  const token = signPanelJwt(
    {
      sub,
      username: typeof flags.username === 'string' ? flags.username : undefined,
      isRootAdmin: Boolean(flags.admin),
      permissions,
    },
    config.secrets.panelJwt,
  );
  // Verify our own token so an operator gets immediate feedback if the secret is wrong.
  verifyPanelJwt(token, config.secrets.panelJwt);
  process.stdout.write(`${token}\n`);
}

function cmdEncrypt(flags: Args['flags']): void {
  const value = String(flags.value ?? '');
  if (!value) {
    throw new Error('--value <plaintext> is required');
  }
  const config = loadConfig();
  process.stdout.write(`${encryptSecret(config.secrets.panelShared, value)}\n`);
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  switch (command) {
    case 'token':
      await cmdToken(flags);
      break;
    case 'jwt':
      cmdJwt(flags);
      break;
    case 'encrypt':
      cmdEncrypt(flags);
      break;
    default:
      process.stderr.write(
        'usage: victus-gateway <token|jwt|encrypt> [options]\n' +
          '  token   --server <id> [--label s] [--name n] [--revoke-existing]\n' +
          '  jwt     --sub <userId> [--username n] [--admin] [--permissions view,build]\n' +
          '  encrypt --value <plaintext>\n',
      );
      process.exit(2);
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
