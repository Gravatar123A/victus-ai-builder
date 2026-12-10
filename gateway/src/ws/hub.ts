import type { Logger } from 'pino';

/** Minimal shape of a ws socket we depend on (lets tests pass a stub). */
export interface HubSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface ServerConnection {
  serverId: string;
  tokenId: number;
  socket: HubSocket;
  connectedAt: number;
  lastSeenAt: number;
}

export interface PanelConnection {
  panelUserId: string;
  socket: HubSocket;
  /** Server ids this panel client is watching. */
  subscriptions: Set<string>;
}

/**
 * In-memory registry of live connections plus JSON fan-out. The gateway is the only component that
 * dials no one: game servers connect outbound to {@link ServerConnection}, and panel clients connect
 * to {@link PanelConnection}. Pub/sub across replicas is a later refinement; a single replica with
 * this registry is the Milestone 3 target.
 */
export class Hub {
  private readonly servers = new Map<string, Set<ServerConnection>>();
  private readonly panels = new Set<PanelConnection>();

  constructor(private readonly logger?: Logger) {}

  // ---------------------------------------------------------------- server (plugin) side

  addServer(conn: ServerConnection): void {
    let set = this.servers.get(conn.serverId);
    if (!set) {
      set = new Set();
      this.servers.set(conn.serverId, set);
    }
    set.add(conn);
    this.logger?.info({ serverId: conn.serverId, connections: set.size }, 'server connected');
  }

  removeServer(conn: ServerConnection): void {
    const set = this.servers.get(conn.serverId);
    if (set) {
      set.delete(conn);
      if (set.size === 0) {
        this.servers.delete(conn.serverId);
      }
    }
    this.logger?.info({ serverId: conn.serverId }, 'server disconnected');
  }

  isServerConnected(serverId: string): boolean {
    return (this.servers.get(serverId)?.size ?? 0) > 0;
  }

  /** Send a message to every live socket for a server. Returns how many sockets received it. */
  sendToServer(serverId: string, message: Record<string, unknown>): number {
    const set = this.servers.get(serverId);
    if (!set) {
      return 0;
    }
    const payload = JSON.stringify({ v: 1, ...message });
    let delivered = 0;
    for (const conn of set) {
      try {
        conn.socket.send(payload);
        delivered++;
      } catch (err) {
        this.logger?.warn({ err, serverId }, 'failed to send to server socket');
      }
    }
    return delivered;
  }

  connectedServers(): string[] {
    return [...this.servers.keys()];
  }

  /** Close server sockets silent for longer than `thresholdMs`. Returns how many were closed. */
  sweepStaleServers(thresholdMs: number): number {
    const now = Date.now();
    let closed = 0;
    for (const set of this.servers.values()) {
      for (const conn of set) {
        if (now - conn.lastSeenAt > thresholdMs) {
          try {
            conn.socket.close(4002, 'heartbeat timeout');
          } catch {
            // ignore
          }
          closed++;
        }
      }
    }
    return closed;
  }

  // ---------------------------------------------------------------- panel side

  addPanel(conn: PanelConnection): void {
    this.panels.add(conn);
  }

  removePanel(conn: PanelConnection): void {
    this.panels.delete(conn);
  }

  /** Broadcast an event to every panel client watching a server. */
  broadcastToPanel(serverId: string, message: Record<string, unknown>): number {
    const payload = JSON.stringify({ v: 1, serverId, ...message });
    let delivered = 0;
    for (const conn of this.panels) {
      if (conn.subscriptions.has(serverId)) {
        try {
          conn.socket.send(payload);
          delivered++;
        } catch (err) {
          this.logger?.warn({ err }, 'failed to send to panel socket');
        }
      }
    }
    return delivered;
  }

  /**
   * Fan a job event to every panel client watching a server. The message already carries its own
   * `type` (stage/job.progress/job.result/…); this only stamps the server id so the client can route
   * it. Job events are panel-only: plan dispatch to the plugin goes through {@link sendToServer}.
   */
  relayJobEvent(serverId: string, message: Record<string, unknown>): void {
    this.broadcastToPanel(serverId, message);
  }
}
