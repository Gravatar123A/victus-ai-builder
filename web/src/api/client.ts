import type {
  BuildPlan,
  EditRequest,
  GatewayConfig,
  HistoryActionResult,
  Job,
  JobEvent,
  JobSummary,
  LibraryEntry,
  RegionScan,
  ScanRequest,
  Server,
  ServerToken,
  UsageResponse,
  Vec3,
} from './types';

/**
 * Runtime configuration, resolved from (in priority order):
 *   1. window.__VICTUS_BUILDER__  — injected by the panel's React-16 container / iframe handshake
 *   2. import.meta.env.VITE_*     — dev + standalone hosting
 *   3. sensible defaults
 */
export interface RuntimeConfig {
  gatewayUrl: string;
  /** Short-lived panel JWT minted by the panel; the SPA never holds the DeepSeek key. */
  token: string | null;
  serverId: string | null;
  permissions: string[];
  username: string | null;
  userId: string | null;
  isRootAdmin: boolean;
  mock: boolean;
}

declare global {
  interface Window {
    __VICTUS_BUILDER__?: Partial<RuntimeConfig>;
  }
}

export function resolveRuntime(): RuntimeConfig {
  const injected = (typeof window !== 'undefined' && window.__VICTUS_BUILDER__) || {};
  const env = import.meta.env as Record<string, string | undefined>;
  const mockFlag =
    injected.mock ?? (env.VITE_MOCK === '1' || env.VITE_MOCK === 'true');
  return {
    gatewayUrl: (injected.gatewayUrl ?? env.VITE_GATEWAY_URL ?? '').replace(/\/$/, ''),
    token: injected.token ?? env.VITE_PANEL_TOKEN ?? null,
    serverId: injected.serverId ?? env.VITE_SERVER_ID ?? null,
    permissions: injected.permissions ?? (env.VITE_PERMISSIONS ? env.VITE_PERMISSIONS.split(',') : []),
    username: injected.username ?? env.VITE_USERNAME ?? null,
    userId: injected.userId ?? env.VITE_USER_ID ?? null,
    isRootAdmin: injected.isRootAdmin ?? false,
    mock: Boolean(mockFlag),
  };
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The REST surface the UI depends on. Implemented by GatewayClient and MockApi. */
export interface Api {
  listServers(): Promise<Server[]>;
  getServer(id: string): Promise<{ server: Server; connected: boolean }>;
  setServerDisabled(id: string, disabled: boolean): Promise<void>;
  listServerTokens(id: string): Promise<ServerToken[]>;
  issueServerToken(id: string, opts?: { label?: string; revokeExisting?: boolean }): Promise<{ token: string; label: string }>;
  setServerByoKey(id: string, apiKey: string | null): Promise<void>;
  /** Ask a connected plugin to reload its config.yml and re-derive services. */
  reloadServerConfig(id: string): Promise<{ delivered: number }>;
  getGatewayConfig(): Promise<GatewayConfig>;

  submitBuild(id: string, body: { prompt: string; world?: string; anchor?: Vec3; continueFrom?: string; provider?: string }): Promise<{ jobId: string; accepted: boolean }>;
  listJobs(id: string, limit?: number): Promise<JobSummary[]>;
  getJob(jobId: string): Promise<Job>;
  getJobEvents(jobId: string, after?: number): Promise<JobEvent[]>;
  approveJob(jobId: string): Promise<void>;
  rejectJob(jobId: string): Promise<void>;
  cancelJob(jobId: string): Promise<void>;
  stopAll(id: string): Promise<void>;

  /** Scan a live region into the compact palette-indexed form the editor/critic consume. */
  scanRegion(id: string, body: ScanRequest): Promise<RegionScan>;
  /** Submit a targeted diff edit; the gateway scans, runs the editor and dispatches `edit.apply`. */
  submitEdit(id: string, body: EditRequest): Promise<{ jobId: string; accepted: boolean }>;
  /** Ask the plugin to undo a job's placement on behalf of its owner. */
  undoJob(jobId: string): Promise<HistoryActionResult>;
  /** Ask the plugin to redo the most recently undone placement. */
  redoJob(jobId: string): Promise<HistoryActionResult>;

  listLibrary(id: string): Promise<LibraryEntry[]>;
  getLibraryEntry(entryId: string): Promise<LibraryEntry>;
  saveLibraryFromJob(id: string, body: { fromJobId: string; name: string; tags?: string[] }): Promise<{ id: string }>;
  saveLibraryFromPlan(id: string, body: { name: string; plan: BuildPlan; style?: string; tags?: string[] }): Promise<{ id: string }>;
  deleteLibraryEntry(entryId: string): Promise<void>;

  getServerUsage(id: string, period?: string): Promise<UsageResponse>;
  getUserUsage(userId: string, period?: string): Promise<{ period: string; user: UsageResponse['server']; limit: number }>;

  /** Download a plan as a `.schem`-ready JSON document (client-side export helper). */
  exportPlan(plan: BuildPlan): Blob;
}

/** REST client for the Victus AI Gateway. */
export class GatewayClient implements Api {
  constructor(private readonly rt: RuntimeConfig) {}

  private headers(json = true): Record<string, string> {
    const h: Record<string, string> = {};
    if (json) h['content-type'] = 'application/json';
    if (this.rt.token) h['authorization'] = `Bearer ${this.rt.token}`;
    return h;
  }

  private url(path: string): string {
    return `${this.rt.gatewayUrl}${path}`;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.url(path), {
        method,
        headers: this.headers(body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new ApiError(0, 'network_error', err instanceof Error ? err.message : 'network error');
    }
    const text = await res.text();
    const parsed: unknown = text ? safeJson(text) : undefined;
    if (!res.ok) {
      const e = (parsed as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
      throw new ApiError(res.status, e?.code ?? 'http_error', e?.message ?? `request failed (${res.status})`, e?.details);
    }
    return parsed as T;
  }

  listServers(): Promise<Server[]> {
    return this.request<{ servers: Server[] }>('GET', '/api/v1/servers').then((r) => r.servers);
  }

  getServer(id: string): Promise<{ server: Server; connected: boolean }> {
    return this.request('GET', `/api/v1/servers/${id}`);
  }

  async setServerDisabled(id: string, disabled: boolean): Promise<void> {
    await this.request('PUT', `/api/v1/servers/${id}/disabled`, { disabled });
  }

  listServerTokens(id: string): Promise<ServerToken[]> {
    return this.request<{ tokens: ServerToken[] }>('GET', `/api/v1/servers/${id}/tokens`).then((r) => r.tokens);
  }

  issueServerToken(id: string, opts?: { label?: string; revokeExisting?: boolean }): Promise<{ token: string; label: string }> {
    return this.request<{ token: { token: string; label: string } }>('POST', `/api/v1/servers/${id}/tokens`, opts ?? {}).then((r) => r.token);
  }

  async setServerByoKey(id: string, apiKey: string | null): Promise<void> {
    await this.request('PUT', `/api/v1/servers/${id}/ai-key`, { apiKey });
  }

  reloadServerConfig(id: string): Promise<{ delivered: number }> {
    return this.request('POST', `/api/v1/servers/${id}/config/reload`);
  }

  getGatewayConfig(): Promise<GatewayConfig> {
    return this.request('GET', '/api/v1/gateway/config');
  }

  submitBuild(id: string, body: { prompt: string; world?: string; anchor?: Vec3; continueFrom?: string; provider?: string }): Promise<{ jobId: string; accepted: boolean }> {
    return this.request('POST', `/api/v1/servers/${id}/jobs`, body);
  }

  listJobs(id: string, limit = 50): Promise<JobSummary[]> {
    return this.request<{ jobs: JobSummary[] }>('GET', `/api/v1/servers/${id}/jobs?limit=${limit}`).then((r) => r.jobs);
  }

  getJob(jobId: string): Promise<Job> {
    return this.request<{ job: Job }>('GET', `/api/v1/jobs/${jobId}`).then((r) => r.job);
  }

  getJobEvents(jobId: string, after = 0): Promise<JobEvent[]> {
    return this.request<{ events: JobEvent[] }>('GET', `/api/v1/jobs/${jobId}/events?after=${after}`).then((r) => r.events);
  }

  async approveJob(jobId: string): Promise<void> {
    await this.request('POST', `/api/v1/jobs/${jobId}/approve`);
  }

  async rejectJob(jobId: string): Promise<void> {
    await this.request('POST', `/api/v1/jobs/${jobId}/reject`);
  }

  async cancelJob(jobId: string): Promise<void> {
    await this.request('POST', `/api/v1/jobs/${jobId}/cancel`);
  }

  async stopAll(id: string): Promise<void> {
    await this.request('POST', `/api/v1/servers/${id}/stop`);
  }

  scanRegion(id: string, body: ScanRequest): Promise<RegionScan> {
    return this.request<{ scan: RegionScan }>('POST', `/api/v1/servers/${id}/scan`, body).then((r) => r.scan);
  }

  submitEdit(id: string, body: EditRequest): Promise<{ jobId: string; accepted: boolean }> {
    return this.request('POST', `/api/v1/servers/${id}/edit`, body);
  }

  undoJob(jobId: string): Promise<HistoryActionResult> {
    return this.request<HistoryActionResult>('POST', `/api/v1/jobs/${jobId}/undo`);
  }

  redoJob(jobId: string): Promise<HistoryActionResult> {
    return this.request<HistoryActionResult>('POST', `/api/v1/jobs/${jobId}/redo`);
  }

  listLibrary(id: string): Promise<LibraryEntry[]> {
    return this.request<{ entries: LibraryEntry[] }>('GET', `/api/v1/servers/${id}/library`).then((r) => r.entries);
  }

  getLibraryEntry(entryId: string): Promise<LibraryEntry> {
    return this.request<{ entry: LibraryEntry }>('GET', `/api/v1/library/${entryId}`).then((r) => r.entry);
  }

  saveLibraryFromJob(id: string, body: { fromJobId: string; name: string; tags?: string[] }): Promise<{ id: string }> {
    return this.request('POST', `/api/v1/servers/${id}/library`, body);
  }

  saveLibraryFromPlan(id: string, body: { name: string; plan: BuildPlan; style?: string; tags?: string[] }): Promise<{ id: string }> {
    return this.request('POST', `/api/v1/servers/${id}/library`, body);
  }

  async deleteLibraryEntry(entryId: string): Promise<void> {
    await this.request('DELETE', `/api/v1/library/${entryId}`);
  }

  getServerUsage(id: string, period?: string): Promise<UsageResponse> {
    const q = period ? `?period=${period}` : '';
    return this.request('GET', `/api/v1/servers/${id}/usage${q}`);
  }

  getUserUsage(userId: string, period?: string): Promise<{ period: string; user: UsageResponse['server']; limit: number }> {
    const q = period ? `?period=${period}` : '';
    return this.request('GET', `/api/v1/users/${userId}/usage${q}`);
  }

  exportPlan(plan: BuildPlan): Blob {
    // A readable, replayable export. `.schem` binary I/O lives in the plugin; this is the DSL document
    // the plugin's /vbuild import accepts.
    return new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' });
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}
