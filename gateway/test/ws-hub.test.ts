import { describe, expect, it } from 'vitest';
import { Hub, type HubSocket } from '../src/ws/hub.js';

class StubSocket implements HubSocket {
  readonly sent: string[] = [];
  closed: { code?: number; reason?: string } | null = null;
  send(data: string): void {
    this.sent.push(data);
  }
  close(code?: number, reason?: string): void {
    this.closed = { code, reason };
  }
  last(): Record<string, unknown> {
    return JSON.parse(this.sent.at(-1)!);
  }
}

describe('Hub', () => {
  it('tracks server connections and fans messages out to all of them', () => {
    const hub = new Hub();
    const a = new StubSocket();
    const b = new StubSocket();
    hub.addServer({ serverId: 'srv-1', tokenId: 1, socket: a, connectedAt: 0, lastSeenAt: Date.now() });
    hub.addServer({ serverId: 'srv-1', tokenId: 2, socket: b, connectedAt: 0, lastSeenAt: Date.now() });

    expect(hub.isServerConnected('srv-1')).toBe(true);
    const delivered = hub.sendToServer('srv-1', { type: 'plan.apply', id: 'j1' });
    expect(delivered).toBe(2);
    expect(a.last()).toMatchObject({ v: 1, type: 'plan.apply', id: 'j1' });
    expect(b.last()).toMatchObject({ type: 'plan.apply' });

    expect(hub.sendToServer('unknown', { type: 'x' })).toBe(0);
    expect(hub.connectedServers()).toEqual(['srv-1']);
  });

  it('removes a server on disconnect', () => {
    const hub = new Hub();
    const conn = { serverId: 's', tokenId: 1, socket: new StubSocket(), connectedAt: 0, lastSeenAt: Date.now() };
    hub.addServer(conn);
    hub.removeServer(conn);
    expect(hub.isServerConnected('s')).toBe(false);
  });

  it('broadcasts job events only to panels subscribed to that server', () => {
    const hub = new Hub();
    const watching = new StubSocket();
    const other = new StubSocket();
    hub.addPanel({ panelUserId: 'u1', socket: watching, subscriptions: new Set(['srv-1']) });
    hub.addPanel({ panelUserId: 'u2', socket: other, subscriptions: new Set(['srv-2']) });

    hub.relayJobEvent('srv-1', { type: 'stage', stage: 'planning', status: 'running' });
    expect(watching.last()).toMatchObject({ v: 1, serverId: 'srv-1', type: 'stage', stage: 'planning' });
    expect(other.sent).toHaveLength(0);
  });

  it('sweeps sockets silent past the threshold', () => {
    const hub = new Hub();
    const stale = new StubSocket();
    const fresh = new StubSocket();
    const now = Date.now();
    hub.addServer({ serverId: 's', tokenId: 1, socket: stale, connectedAt: 0, lastSeenAt: now - 60_000 });
    hub.addServer({ serverId: 's', tokenId: 2, socket: fresh, connectedAt: 0, lastSeenAt: now });

    const closed = hub.sweepStaleServers(30_000);
    expect(closed).toBe(1);
    expect(stale.closed?.code).toBe(4002);
    expect(fresh.closed).toBeNull();
  });
});
