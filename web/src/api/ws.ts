import type { PanelWsMessage } from './types';

export type ConnectionState = 'connecting' | 'open' | 'closed';

export interface SocketHandlers {
  onMessage?(msg: PanelWsMessage): void;
  onState?(state: ConnectionState): void;
}

/**
 * The panel UI's live channel (`/ws/panel`). Authenticated with the panel JWT; the caller must hold
 * the `view` permission for the server. Reconnects with capped exponential backoff and re-subscribes.
 */
export class PanelSocket {
  private ws: WebSocket | null = null;
  private closedByUs = false;
  private attempt = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private subscriptions = new Set<string>();
  private state: ConnectionState = 'closed';

  constructor(
    private readonly baseUrl: string,
    private readonly token: string | null,
    private readonly handlers: SocketHandlers = {},
  ) {}

  private wsUrl(): string {
    const base = this.baseUrl || (typeof location !== 'undefined' ? location.origin : '');
    // Preserve any path prefix on the gateway base URL (e.g. https://host/ai-builder) — a leading
    // '/' in the second `new URL()` arg would otherwise resolve against the origin and drop it.
    const wsBase = (base.startsWith('ws') ? base : httpToWs(base || 'http://localhost')).replace(/\/+$/, '');
    const url = new URL(`${wsBase}/ws/panel`);
    if (this.token) url.searchParams.set('token', this.token);
    return url.toString();
  }

  connect(): void {
    this.closedByUs = false;
    this.open();
  }

  private open(): void {
    this.setState('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.wsUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.setState('open');
      for (const serverId of this.subscriptions) this.send({ type: 'subscribe', serverId });
      this.startPing();
    };
    ws.onmessage = (ev) => {
      let msg: PanelWsMessage;
      try {
        msg = JSON.parse(String(ev.data)) as PanelWsMessage;
      } catch {
        return;
      }
      if (msg.type === 'pong') return;
      this.handlers.onMessage?.(msg);
    };
    ws.onclose = () => {
      this.stopPing();
      this.setState('closed');
      if (!this.closedByUs) this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose follows; nothing else to do.
    };
  }

  private scheduleReconnect(): void {
    this.attempt += 1;
    const delay = Math.min(30_000, 500 * 2 ** Math.min(this.attempt, 6)) + Math.random() * 400;
    this.reconnectTimer = setTimeout(() => this.open(), delay);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => this.send({ type: 'ping' }), 20_000);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.handlers.onState?.(state);
  }

  subscribe(serverId: string): void {
    this.subscriptions.add(serverId);
    this.send({ type: 'subscribe', serverId });
  }

  unsubscribe(serverId: string): void {
    this.subscriptions.delete(serverId);
    this.send({ type: 'unsubscribe', serverId });
  }

  send(msg: PanelWsMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ v: 1, ...msg }));
    }
  }

  close(): void {
    this.closedByUs = true;
    this.stopPing();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
    this.setState('closed');
  }

  get connectionState(): ConnectionState {
    return this.state;
  }
}

function httpToWs(url: string): string {
  if (url.startsWith('https://')) return `wss://${url.slice('https://'.length)}`;
  if (url.startsWith('http://')) return `ws://${url.slice('http://'.length)}`;
  return url;
}
