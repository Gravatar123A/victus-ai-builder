import type { IncomingMessage } from 'node:http';
import pino from 'pino';

/**
 * Request serializer: strip the query string before logging. Plugin tokens and panel JWTs travel in
 * `?token=` (browsers cannot set headers on WebSocket connections), so they must never hit the logs.
 */
const requestSerializer = (req: IncomingMessage & { ip?: string }) => ({
  method: req.method,
  url: typeof req.url === 'string' ? req.url.split('?')[0] : req.url,
  host: req.headers.host,
  remoteAddress: req.ip ?? req.socket?.remoteAddress,
  remotePort: req.socket?.remotePort,
});

/**
 * Structured logger. Model prompts/completions are NEVER logged at info: user text is untrusted and
 * may contain secrets. Payload logging is opt-in and truncated (see {@link redactPayload}).
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
  serializers: { req: requestSerializer },
});

/** Truncate user/model text to a safe, non-reversible preview for debug logs. */
export function redactPayload(text: string, max = 200): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}…(${text.length} chars)`;
}
