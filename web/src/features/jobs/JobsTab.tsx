import { CheckCircle2, Clock, RefreshCw, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApp } from '../../state/app';
import { ACTIVE_STATUSES, useJob, useJobs } from '../../api/hooks';
import type { JobStatus, JobSummary } from '../../api/types';
import { Button, Card, EmptyState, Modal, SectionTitle, Spinner, StatusPill, Tabs } from '../../components/ui';
import { Preview3D } from '../preview/Preview3D';
import { StageTimeline } from '../pipeline/StageTimeline';
import { useStageTimeline } from '../../api/hooks';
import { compactNumber, fullNumber, relativeTime, usd } from '../../lib/format';
import { cn } from '../../lib/cn';

type Filter = 'active' | 'all' | 'done' | 'failed';

export function JobsTab(): JSX.Element {
  const { api, can, toast } = useApp();
  const jobs = useJobs(100);
  const [filter, setFilter] = useState<Filter>('active');
  const [selected, setSelected] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const list = useMemo<JobSummary[]>(() => {
    const all = jobs.data ?? [];
    switch (filter) {
      case 'active':
        return all.filter((j) => ACTIVE_STATUSES.has(j.status));
      case 'done':
        return all.filter((j) => j.status === 'done');
      case 'failed':
        return all.filter((j) => j.status === 'failed' || j.status === 'cancelled');
      default:
        return all;
    }
  }, [jobs.data, filter]);

  async function act(fn: () => Promise<void>, jobId: string, ok: string): Promise<void> {
    setBusy(jobId);
    try {
      await fn();
      toast('success', ok);
      await jobs.reload();
    } catch (err) {
      toast('error', 'Action failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle
          title="Job manager"
          hint={`${list.length} job${list.length === 1 ? '' : 's'} — queue, progress and controls.`}
          right={
            <div className="flex items-center gap-2">
              <Tabs<Filter>
                tabs={[
                  { id: 'active', label: 'Active', badge: (jobs.data ?? []).filter((j) => ACTIVE_STATUSES.has(j.status)).length },
                  { id: 'all', label: 'All' },
                  { id: 'done', label: 'Done' },
                  { id: 'failed', label: 'Failed' },
                ]}
                value={filter}
                onChange={setFilter}
              />
              <Button variant="subtle" size="sm" onClick={() => void jobs.reload()} aria-label="Refresh">
                <RefreshCw className={cn('h-3.5 w-3.5', jobs.loading && 'animate-spin')} />
              </Button>
            </div>
          }
        />
        {jobs.loading && !jobs.data ? (
          <div className="flex justify-center py-10">
            <Spinner className="h-5 w-5 text-accent" />
          </div>
        ) : list.length === 0 ? (
          <EmptyState icon={<Clock className="h-6 w-6" />} title="No jobs here" hint="Submit a build from the Build tab, or widen the filter." />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((job) => (
              <li key={job.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <StatusPill status={job.status} />
                    <span className="truncate text-sm">{job.prompt}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-content-muted">
                    <span className="font-mono">{job.id.slice(0, 8)}</span>
                    {job.username && <span>by {job.username}</span>}
                    <span>{relativeTime(job.updatedAt)}</span>
                    {job.blockCount != null && <span>{fullNumber(job.blockCount)} blocks</span>}
                    {job.costUsd > 0 && <span>{usd(job.costUsd)}</span>}
                    {job.iterations > 0 && <span>{job.iterations} refine pass{job.iterations > 1 ? 'es' : ''}</span>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {job.status === 'awaiting_approval' && can('admin') && (
                    <>
                      <Button size="sm" variant="accent" loading={busy === job.id} onClick={() => act(() => api.approveJob(job.id), job.id, 'Approved')}>
                        Approve
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => act(() => api.rejectJob(job.id), job.id, 'Rejected')}>
                        Reject
                      </Button>
                    </>
                  )}
                  {ACTIVE_STATUSES.has(job.status) && can('build') && (
                    <Button size="sm" variant="danger" loading={busy === job.id} onClick={() => act(() => api.cancelJob(job.id), job.id, 'Cancelled')}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSelected(job.id);
                      setDetailOpen(true);
                    }}
                  >
                    Details
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <JobDetailModal jobId={detailOpen ? selected : null} onClose={() => setDetailOpen(false)} />
    </div>
  );
}

function JobDetailModal({ jobId, onClose }: { jobId: string | null; onClose(): void }): JSX.Element {
  const job = useJob(jobId);
  const { stages, progress } = useStageTimeline(jobId);
  const data = job.data;
  return (
    <Modal open={Boolean(jobId)} onClose={onClose} title={data ? `Job ${data.id.slice(0, 8)}` : 'Job'} wide>
      {!data ? (
        <div className="flex justify-center py-10">
          <Spinner className="h-5 w-5 text-accent" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <StatusPill status={data.status} />
              <span className="text-xs text-content-muted">{relativeTime(data.createdAt)}</span>
            </div>
            <p className="text-sm">{data.prompt}</p>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <Stat label="Blocks" value={data.blockCount != null ? fullNumber(data.blockCount) : '—'} />
              <Stat label="Cost" value={usd(data.costUsd)} />
              <Stat label="Tokens in" value={compactNumber(data.tokensIn)} />
              <Stat label="Tokens out" value={compactNumber(data.tokensOut)} />
              <Stat label="Cache hits" value={compactNumber(data.cacheHitTokens)} />
              <Stat label="Refine passes" value={String(data.iterations)} />
            </dl>
            {data.error && <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-300">{data.error}</p>}
            {data.materials && Object.keys(data.materials).length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium text-content-muted">Materials (by palette key)</p>
                <ul className="space-y-1">
                  {Object.entries(data.materials).map(([k, v]) => (
                    <li key={k} className="flex items-center justify-between text-xs">
                      <span className="font-mono">{k}</span>
                      <span className="text-content-muted">{number(v)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="space-y-3">
            <div className="rounded-xl border border-line p-2">
              <StageTimeline stages={stages} progress={progress} active={ACTIVE_STATUSES.has(data.status)} />
            </div>
            <div className="h-56">
              <Preview3D preview={data.preview ?? null} className="h-full" />
            </div>
            {data.status === 'done' && (
              <p className="flex items-center gap-1.5 text-xs text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Completed in {relativeTime(data.finishedAt)}.
              </p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="rounded-lg border border-line bg-bg-muted/40 p-2">
      <dt className="text-[10px] uppercase tracking-wide text-content-muted">{label}</dt>
      <dd className="mt-0.5 font-mono text-sm">{value}</dd>
    </div>
  );
}

function number(v: number): string {
  return fullNumber(Math.round(v * 100) / 100);
}

// keeps the JSDoc type import honest for the status union used above
export type { JobStatus };
