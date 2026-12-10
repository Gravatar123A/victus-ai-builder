import { ArrowRight, GitCompare, History as HistoryIcon, Redo2, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApp, errText } from '../../state/app';
import { useJob, useJobs } from '../../api/hooks';
import type { JobSummary } from '../../api/types';
import { Button, Card, EmptyState, SectionTitle, Spinner, StatusPill } from '../../components/ui';
import { diffMaterials, diffPlans } from '../../lib/diff';
import { fullNumber, relativeTime, usd } from '../../lib/format';
import { cn } from '../../lib/cn';

/**
 * History timeline. The diff compares a job against the one before it, at plan level.
 *
 * Undo/redo snapshots live in the plugin; the gateway dispatches them on behalf of the job's owner
 * (Milestone 5). Panel buttons below ask the plugin to apply the owner's top undo/redo snapshot to
 * the world.
 */
export function HistoryTab({ onOpenLibrary }: { onOpenLibrary(): void }): JSX.Element {
  const { can, api, toast } = useApp();
  const jobs = useJobs(100);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<'undo' | 'redo' | null>(null);

  const completed = useMemo(() => (jobs.data ?? []).filter((j) => j.status === 'done' && j.blockCount != null), [jobs.data]);
  const idx = completed.findIndex((j) => j.id === selected);
  const current = idx >= 0 ? completed[idx]! : null;
  const previous = idx >= 0 ? completed[idx + 1] ?? null : null;

  const currentJob = useJob(current?.id ?? null);
  const previousJob = useJob(previous?.id ?? null);

  const grouped = useMemo(() => groupByDay(jobs.data ?? []), [jobs.data]);

  const planDiff = useMemo(
    () => diffPlans(previousJob.data?.plan ?? null, currentJob.data?.plan ?? null, previousJob.data?.preview ?? null, currentJob.data?.preview ?? null),
    [previousJob.data, currentJob.data],
  );
  const materialDelta = useMemo(() => diffMaterials(previousJob.data?.materials ?? null, currentJob.data?.materials ?? null), [previousJob.data, currentJob.data]);

  const canUndo = can('undo');
  const canDispatch = canUndo && Boolean(current) && Boolean(current?.userId);

  async function dispatch(action: 'undo' | 'redo'): Promise<void> {
    if (!current) return;
    setBusy(action);
    try {
      const res = action === 'undo' ? await api.undoJob(current.id) : await api.redoJob(current.id);
      toast('success', action === 'undo' ? 'Undo dispatched' : 'Redo dispatched', res.delivered > 0 ? 'Applied by the connected server.' : 'The server is not connected.');
    } catch (err) {
      toast('error', `Could not ${action}`, errText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(280px,1fr)_minmax(340px,1.3fr)]">
      <Card className="max-h-[76vh] overflow-y-auto vb-scroll">
        <SectionTitle
          title="Timeline"
          hint="Every job for this server, newest first."
          right={
            <div className="flex gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                loading={busy === 'undo'}
                disabled={!canDispatch || busy !== null}
                onClick={() => void dispatch('undo')}
                title={
                  canDispatch
                    ? `Ask the plugin to undo “${current?.prompt.slice(0, 28)}…” as its owner`
                    : canUndo
                      ? 'Select a finished build owned by a player to undo'
                      : 'You need the undo permission'
                }
              >
                <Undo2 className="h-3.5 w-3.5" /> Undo
              </Button>
              <Button
                size="sm"
                variant="ghost"
                loading={busy === 'redo'}
                disabled={!canDispatch || busy !== null}
                onClick={() => void dispatch('redo')}
                title={
                  canDispatch
                    ? 'Ask the plugin to redo the most recently undone placement'
                    : canUndo
                      ? 'Select a finished build owned by a player to redo'
                      : 'You need the undo permission'
                }
              >
                <Redo2 className="h-3.5 w-3.5" /> Redo
              </Button>
            </div>
          }
        />
        {jobs.loading && !jobs.data ? (
          <p className="py-8 text-center text-xs text-content-muted">Loading…</p>
        ) : grouped.length === 0 ? (
          <EmptyState icon={<HistoryIcon className="h-6 w-6" />} title="No history yet" hint="Finished builds appear here with a diff against the previous version." />
        ) : (
          <div className="space-y-5">
            {grouped.map(([day, entries]) => (
              <div key={day}>
                <p className="mb-2 text-[11px] uppercase tracking-wide text-content-muted">{day}</p>
                <ol className="relative space-y-2 border-l border-line pl-4">
                  {entries.map((job) => (
                    <li key={job.id}>
                      <button
                        onClick={() => setSelected(job.id)}
                        className={cn(
                          'w-full rounded-xl border px-3 py-2 text-left transition',
                          selected === job.id ? 'border-accent/50 bg-accent/5' : 'border-line hover:border-line-strong',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <StatusPill status={job.status} />
                          <span className="text-[11px] text-content-muted">{relativeTime(job.updatedAt)}</span>
                        </div>
                        <p className="mt-1 truncate text-sm">{job.prompt}</p>
                        <p className="mt-0.5 text-[11px] text-content-muted">
                          {job.blockCount != null ? `${fullNumber(job.blockCount)} blocks` : 'no blocks'} · {usd(job.costUsd)}
                        </p>
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle
          title="Diff"
          hint={current ? `Comparing “${current.prompt.slice(0, 44)}” with ${previous ? 'the previous completed build' : 'nothing (first build)'}.` : 'Select a completed build to compare.'}
          right={
            current && (
              <Button size="sm" variant="ghost" onClick={onOpenLibrary}>
                <GitCompare className="h-3.5 w-3.5" /> Library
              </Button>
            )
          }
        />
        {!current ? (
          <EmptyState icon={<GitCompare className="h-6 w-6" />} title="Nothing selected" hint="Pick a finished build on the left." />
        ) : currentJob.loading ? (
          <div className="flex justify-center py-10">
            <Spinner className="h-5 w-5 text-accent" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <Metric label="Blocks" value={fullNumber(current.blockCount)} sub={previous ? delta(current.blockCount, previous.blockCount) : '—'} />
              <Metric label="Cost" value={usd(current.costUsd)} sub={previous ? deltaMoney(current.costUsd, previous.costUsd) : '—'} />
              <Metric label="Refines" value={String(current.iterations)} sub={previous ? deltaStr(current.iterations, previous.iterations) : '—'} />
            </div>

            {previous ? (
              <>
                <DiffGroup title="Sections" added={planDiff.addedSections} removed={planDiff.removedSections} changed={planDiff.changedSections.map((c) => `${c.id}: ${c.from} → ${c.to}`)} />
                <DiffGroup title="Palette" added={planDiff.paletteAdded} removed={planDiff.paletteRemoved} changed={planDiff.paletteChanged.map((c) => `${c.block}: ${c.from.replace(/^minecraft:/, '')} → ${c.to.replace(/^minecraft:/, '')}`)} />
                <div>
                  <p className="mb-1 text-xs font-medium text-content-muted">Material changes</p>
                  {Object.keys(materialDelta).length === 0 ? (
                    <p className="text-xs text-content-muted">No change.</p>
                  ) : (
                    <ul className="space-y-1">
                      {Object.entries(materialDelta).map(([k, v]) => (
                        <li key={k} className="flex items-center justify-between text-xs">
                          <span className="font-mono">{k}</span>
                          <span className={v > 0 ? 'text-emerald-300' : 'text-red-300'}>
                            {v > 0 ? '+' : ''}
                            {fullNumber(v)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-content-muted">This is the first completed build — nothing earlier to compare against.</p>
            )}

            <p className="rounded-lg border border-line bg-bg-muted/40 p-2 text-[11px] text-content-muted">
              Undo/redo are applied by the plugin to the job owner’s world when you select a finished build and use the
              buttons above. The Edit tab can also run live, region-targeted edits.
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}

function DiffGroup({ title, added, removed, changed }: { title: string; added: string[]; removed: string[]; changed: string[] }): JSX.Element {
  const empty = added.length === 0 && removed.length === 0 && changed.length === 0;
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-content-muted">{title}</p>
      {empty ? (
        <p className="text-xs text-content-muted">No change.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {added.map((x) => (
            <span key={`a-${x}`} className="vb-chip border-emerald-500/40 text-emerald-300">
              + {x}
            </span>
          ))}
          {removed.map((x) => (
            <span key={`r-${x}`} className="vb-chip border-red-500/40 text-red-300">
              − {x}
            </span>
          ))}
          {changed.map((x) => (
            <span key={`c-${x}`} className="vb-chip border-amber-500/40 text-amber-300">
              <ArrowRight className="h-3 w-3" /> {x}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub: string }): JSX.Element {
  return (
    <div className="rounded-xl border border-line bg-bg-muted/40 p-3">
      <p className="text-[10px] uppercase tracking-wide text-content-muted">{label}</p>
      <p className="mt-0.5 font-mono text-base">{value}</p>
      <p className={cn('text-[11px]', sub.startsWith('+') ? 'text-emerald-300' : sub.startsWith('-') ? 'text-red-300' : 'text-content-muted')}>{sub}</p>
    </div>
  );
}

function delta(next: number | null, prev: number | null): string {
  if (next == null || prev == null) return '—';
  const d = next - prev;
  return d === 0 ? '±0' : d > 0 ? `+${fullNumber(d)}` : `-${fullNumber(Math.abs(d))}`;
}
function deltaMoney(next: number, prev: number): string {
  const d = next - prev;
  return d === 0 ? '±0' : d > 0 ? `+${usd(d)}` : `-${usd(Math.abs(d))}`;
}
function deltaStr(next: number, prev: number): string {
  const d = next - prev;
  return d === 0 ? '±0' : d > 0 ? `+${d}` : `${d}`;
}

function groupByDay(jobs: JobSummary[]): [string, JobSummary[]][] {
  const map = new Map<string, JobSummary[]>();
  for (const job of jobs) {
    const day = new Date(job.createdAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    const list = map.get(day) ?? [];
    list.push(job);
    map.set(day, list);
  }
  return [...map.entries()];
}
