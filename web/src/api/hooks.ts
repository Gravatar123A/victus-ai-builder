import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../state/app';
import type {
  GatewayConfig,
  Job,
  JobSummary,
  LibraryEntry,
  PanelWsMessage,
  ServerToken,
  StageTimelineEntry,
  UsageResponse,
} from './types';

export interface AsyncState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload(): Promise<void>;
}

/** Generic async loader with a manual reload. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], options: { enabled?: boolean } = {}): AsyncState<T> {
  const enabled = options.enabled ?? true;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(enabled);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      setData(await fnRef.current());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);

  useEffect(() => {
    void run();
  }, [run]);

  return { data, error, loading, reload: run };
}

/** Poll a loader on an interval (used as a fallback when the live socket is quiet). */
export function usePoll<T>(state: AsyncState<T>, ms: number, active = true): void {
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => void state.reload(), ms);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, active, state.reload]);
}

export function useJobs(limit = 50): AsyncState<JobSummary[]> {
  const { api, serverId } = useApp();
  const state = useAsync<JobSummary[]>(() => (serverId ? api.listJobs(serverId, limit) : Promise.resolve([])), [api, serverId, limit]);
  const { onMessage } = useApp();
  useEffect(
    () =>
      onMessage((msg) => {
        if (msg.type.startsWith('job') || msg.type === 'stage' || msg.type === 'jobs.stopped') void state.reload();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onMessage],
  );
  usePoll(state, 5000, true);
  return state;
}

export function useJob(jobId: string | null): AsyncState<Job> {
  const { api } = useApp();
  const state = useAsync<Job>(() => (jobId ? api.getJob(jobId) : Promise.resolve(null as unknown as Job)), [api, jobId], { enabled: Boolean(jobId) });
  const { onMessage } = useApp();
  useEffect(
    () =>
      onMessage((msg) => {
        if (msg.id === jobId) void state.reload();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onMessage, jobId],
  );
  // Recover terminal results even if the socket dropped or the result preceded subscription.
  usePoll(state, 3000, Boolean(jobId && (!state.data || state.data.id !== jobId || ACTIVE_STATUSES.has(state.data.status))));
  return state;
}

export function useGatewayConfig(): AsyncState<GatewayConfig> {
  const { api } = useApp();
  return useAsync<GatewayConfig>(() => api.getGatewayConfig(), [api]);
}

export function useUsage(period?: string): AsyncState<UsageResponse> {
  const { api, serverId } = useApp();
  return useAsync<UsageResponse>(
    () => (serverId ? api.getServerUsage(serverId, period) : Promise.reject(new Error('no server'))),
    [api, serverId, period],
  );
}

export function useLibrary(): AsyncState<LibraryEntry[]> {
  const { api, serverId } = useApp();
  return useAsync<LibraryEntry[]>(() => (serverId ? api.listLibrary(serverId) : Promise.resolve([])), [api, serverId]);
}

/** Plugin tokens for a server (admin view). Only metadata is returned; the secret is never readable. */
export function useServerTokens(serverId: string | null): AsyncState<ServerToken[]> {
  const { api } = useApp();
  return useAsync<ServerToken[]>(() => (serverId ? api.listServerTokens(serverId) : Promise.resolve([])), [api, serverId], { enabled: Boolean(serverId) });
}

/**
 * Accumulate the live stage timeline for one job (or the busiest active job). Also mirrors progress
 * frames. Falls back to the persisted `job_events` when the socket is unavailable.
 */
export function useStageTimeline(jobId: string | null): { stages: StageTimelineEntry[]; progress: number | null } {
  const { onMessage, api } = useApp();
  const [stages, setStages] = useState<StageTimelineEntry[]>([]);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    setStages([]);
    setProgress(null);
    if (!jobId) return;
    // Replay persisted events first (survives reloads).
    void api
      .getJobEvents(jobId)
      .then((events) => {
        setStages(
          events
            .filter((e) => e.type === 'stage' && e.stage)
            .map((e) => {
              const payload = e.payload as { status?: StageTimelineEntry['status']; detail?: string; progress?: number } | undefined;
              return {
                stage: e.stage as string,
                status: payload?.status ?? 'info',
                detail: payload?.detail,
                progress: payload?.progress,
                at: new Date(e.createdAt).getTime(),
              };
            }),
        );
      })
      .catch(() => undefined);

    return onMessage((msg: PanelWsMessage) => {
      if (msg.id !== jobId) return;
      if (msg.type === 'stage' && msg.stage) {
        setStages((prev) => {
          // Collapse consecutive `running`→`ok` for the same stage.
          const last = prev[prev.length - 1];
          const entry: StageTimelineEntry = {
            stage: msg.stage as string,
            status: (msg.status as StageTimelineEntry['status']) ?? 'info',
            detail: msg.detail,
            progress: msg.progress,
            at: Date.now(),
          };
          if (last && last.stage === entry.stage && last.status === 'running' && entry.status === 'ok') {
            return [...prev.slice(0, -1), entry];
          }
          return [...prev, entry];
        });
      }
      if (msg.type === 'job.progress') {
        const placed = Number((msg as Record<string, unknown>).placed ?? 0);
        const total = Number((msg as Record<string, unknown>).total ?? 0);
        if (total > 0) setProgress(Math.min(1, placed / total));
      }
    });
  }, [jobId, onMessage, api]);

  return { stages, progress };
}

/** A rolling live log of every panel message, for the Logs tab. */
export function useLiveLog(limit = 200): { entries: PanelWsMessage[]; clear(): void } {
  const { onMessage } = useApp();
  const [entries, setEntries] = useState<PanelWsMessage[]>([]);
  useEffect(
    () =>
      onMessage((msg) => {
        setEntries((prev) => [...prev.slice(-(limit - 1)), msg]);
      }),
    [onMessage, limit],
  );
  return { entries, clear: useCallback(() => setEntries([]), []) };
}

/** Ticking clock for relative timestamps. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export const ACTIVE_STATUSES: ReadonlySet<string> = new Set([
  'queued',
  'planning',
  'building',
  'validating',
  'previewing',
  'executing',
  'verifying',
  'awaiting_approval',
]);
