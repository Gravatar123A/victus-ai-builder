import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Per-server WebSocket tokens and panel-issued signed payloads.
 *
 * Security model:
 *  - The plaintext server token is shown to the panel exactly once; only a SHA-256 hash is stored.
 *  - The token is scoped to one server id. Rotating revokes the previous token.
 *  - Panel → gateway control calls are signed with a shared-secret HMAC so the gateway can trust the
 *    "which server is this" assertion without a session round-trip.
 */

export function generateServerToken(): string {
  // 32 bytes of entropy, URL-safe.
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Constant-time comparison of two hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export interface SignedRequestInput {
  method: string;
  path: string;
  body: string;
  timestamp: number;
}

/** Canonical string signed by the panel. The timestamp is part of the signature to bound replay. */
export function canonicalize(input: SignedRequestInput): string {
  return `${input.method.toUpperCase()}\n${input.path}\n${input.timestamp}\n${input.body}`;
}

export function signPanelRequest(secret: string, input: SignedRequestInput): string {
  return createHmac('sha256', secret).update(canonicalize(input), 'utf8').digest('hex');
}

export interface VerifyOptions {
  /** Maximum accepted clock skew, milliseconds. */
  toleranceMs?: number;
  now?: number;
}

/**
 * Verify a panel signature. Returns a reason string when invalid, or null when valid.
 * The caller must supply the RAW request body string (before JSON parsing re-serializes it).
 */
export function verifyPanelSignature(
  secret: string,
  input: SignedRequestInput,
  signature: string,
  options: VerifyOptions = {},
): string | null {
  const tolerance = options.toleranceMs ?? 5 * 60 * 1000;
  const now = options.now ?? Date.now();
  if (Math.abs(now - input.timestamp) > tolerance) {
    return 'stale signature (clock skew too large)';
  }
  const expected = signPanelRequest(secret, input);
  if (expected.length !== signature.length) {
    return 'bad signature length';
  }
  if (!safeEqualHex(expected, signature)) {
    return 'bad signature';
  }
  return null;
}

/** Encrypt a bring-your-own DeepSeek key at rest with a key derived from the panel secret. */
export function encryptSecret(secret: string, plaintext: string): string {
  const key = createHash('sha256').update(secret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${enc.toString('base64url')}`;
}

export function decryptSecret(secret: string, payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('unrecognised encrypted payload');
  }
  const key = createHash('sha256').update(secret).digest();
  const iv = Buffer.from(parts[1]!, 'base64url');
  const tag = Buffer.from(parts[2]!, 'base64url');
  const data = Buffer.from(parts[3]!, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
