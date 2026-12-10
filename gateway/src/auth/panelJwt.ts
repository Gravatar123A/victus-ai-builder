import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PanelClaims } from './panelAuth.js';

/**
 * Dependency-free HS256 JWT sign/verify for the panel session. The panel mints a token signed with the
 * shared `PANEL_JWT_SECRET`; the gateway verifies it here (REST via @fastify/jwt, WS directly). We do
 * not accept `alg: none` or any algorithm other than HS256.
 */

interface JwtPayload extends PanelClaims {
  iat?: number;
  exp?: number;
  iss?: string;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

export function signPanelJwt(
  claims: PanelClaims,
  secret: string,
  opts: { ttlSeconds?: number; now?: number; issuer?: string } = {},
): string {
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: JwtPayload = {
    ...claims,
    iat: now,
    exp: now + (opts.ttlSeconds ?? 3600),
    ...(opts.issuer ? { iss: opts.issuer } : {}),
  };
  const body = b64url(JSON.stringify(payload));
  const signature = sign(`${header}.${body}`, secret);
  return `${header}.${body}.${signature}`;
}

export function verifyPanelJwt(
  token: string,
  secret: string,
  opts: { now?: number; issuer?: string } = {},
): PanelClaims {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('malformed token');
  }
  const [header, body, signature] = parts as [string, string, string];
  const expected = sign(`${header}.${body}`, secret);
  if (expected.length !== signature.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) {
    throw new Error('bad signature');
  }
  const decodedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as { alg?: string };
  if (decodedHeader.alg !== 'HS256') {
    throw new Error(`unsupported alg: ${decodedHeader.alg}`);
  }
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as JwtPayload;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && payload.exp < now) {
    throw new Error('token expired');
  }
  if (opts.issuer && payload.iss !== opts.issuer) {
    throw new Error('bad issuer');
  }
  return { sub: payload.sub, serverId: payload.serverId, username: payload.username, isRootAdmin: payload.isRootAdmin, permissions: payload.permissions };
}
