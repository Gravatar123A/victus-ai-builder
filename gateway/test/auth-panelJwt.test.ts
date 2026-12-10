import { describe, expect, it } from 'vitest';
import { signPanelJwt, verifyPanelJwt } from '../src/auth/panelJwt.js';

const secret = 'jwt-secret';

describe('panel JWT', () => {
  it('round-trips claims', () => {
    const token = signPanelJwt(
      { sub: 'user-1', serverId: 'srv-1', username: 'ada', isRootAdmin: false, permissions: ['view', 'build'] },
      secret,
      { ttlSeconds: 3600 },
    );
    const claims = verifyPanelJwt(token, secret);
    expect(claims.sub).toBe('user-1');
    expect(claims.serverId).toBe('srv-1');
    expect(claims.username).toBe('ada');
    expect(claims.permissions).toEqual(['view', 'build']);
  });

  it('rejects an expired token', () => {
    const token = signPanelJwt({ sub: 'u' }, secret, { now: 1000, ttlSeconds: 10 });
    expect(() => verifyPanelJwt(token, secret, { now: 2000 })).toThrow(/expired/);
  });

  it('rejects a tampered payload', () => {
    const token = signPanelJwt({ sub: 'u' }, secret);
    const [h, , s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'admin', isRootAdmin: true, iat: 0, exp: 9_999_999_999 })).toString('base64url');
    expect(() => verifyPanelJwt(`${h}.${forged}.${s}`, secret)).toThrow(/bad signature/);
  });

  it('rejects a token signed with another secret', () => {
    const token = signPanelJwt({ sub: 'u' }, 'other');
    expect(() => verifyPanelJwt(token, secret)).toThrow(/bad signature/);
  });

  it('rejects a malformed token', () => {
    expect(() => verifyPanelJwt('not.a.jwt.at.all', secret)).toThrow(/malformed/);
    expect(() => verifyPanelJwt('onlyone', secret)).toThrow(/malformed/);
  });
});
