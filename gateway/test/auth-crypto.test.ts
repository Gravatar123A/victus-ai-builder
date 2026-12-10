import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  generateServerToken,
  hashToken,
  safeEqualHex,
  signPanelRequest,
  verifyPanelSignature,
} from '../src/auth/crypto.js';

describe('server tokens', () => {
  it('hashes deterministically and yields 64 hex chars', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken('abc')).not.toBe(hashToken('abd'));
  });

  it('generates unique, URL-safe tokens', () => {
    const a = generateServerToken();
    const b = generateServerToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(a.length).toBeGreaterThanOrEqual(40);
  });

  it('compares hex digests in constant time correctly', () => {
    const h = hashToken('secret');
    expect(safeEqualHex(h, h)).toBe(true);
    expect(safeEqualHex(h, hashToken('other'))).toBe(false);
    expect(safeEqualHex(h, 'short')).toBe(false);
  });
});

describe('bring-your-own-key encryption', () => {
  it('round-trips a secret', () => {
    const blob = encryptSecret('shared-secret', 'sk-super-secret-value');
    expect(blob.startsWith('v1:')).toBe(true);
    expect(blob).not.toContain('sk-super-secret-value');
    expect(decryptSecret('shared-secret', blob)).toBe('sk-super-secret-value');
  });

  it('uses a fresh IV each call (same plaintext → different blob)', () => {
    const a = encryptSecret('s', 'same');
    const b = encryptSecret('s', 'same');
    expect(a).not.toBe(b);
    expect(decryptSecret('s', a)).toBe(decryptSecret('s', b));
  });

  it('fails to decrypt with the wrong secret or a tampered blob', () => {
    const blob = encryptSecret('right', 'value');
    expect(() => decryptSecret('wrong', blob)).toThrow();
    const parts = blob.split(':');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decryptSecret('right', parts.join(':'))).toThrow();
  });
});

describe('panel request signing', () => {
  const secret = 'panel-shared-secret';
  const input = { method: 'POST', path: '/api/v1/servers/abc/ai-key', body: '{"apiKey":"x"}', timestamp: 1_000_000 };

  it('accepts a valid, fresh signature', () => {
    const sig = signPanelRequest(secret, input);
    expect(verifyPanelSignature(secret, input, sig, { now: input.timestamp + 1000 })).toBeNull();
  });

  it('rejects a stale signature', () => {
    const sig = signPanelRequest(secret, input);
    expect(verifyPanelSignature(secret, input, sig, { now: input.timestamp + 10 * 60 * 1000 })).toMatch(/stale/);
  });

  it('rejects a tampered body', () => {
    const sig = signPanelRequest(secret, input);
    const tampered = { ...input, body: '{"apiKey":"y"}' };
    expect(verifyPanelSignature(secret, tampered, sig, { now: input.timestamp + 1000 })).toMatch(/bad signature/);
  });

  it('rejects a signature from the wrong secret', () => {
    const sig = signPanelRequest('other', input);
    expect(verifyPanelSignature(secret, input, sig, { now: input.timestamp + 1000 })).toMatch(/bad signature/);
  });
});
