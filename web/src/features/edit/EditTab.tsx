import { ArrowLeftRight, Boxes, ScanSearch, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../state/app';
import { useGatewayConfig, useJob, useJobs, useLibrary, useStageTimeline } from '../../api/hooks';
import type { Bounds, BuildPlan, PlanPreview, RegionScan } from '../../api/types';
import { Button, Card, EmptyState, Field, Input, SectionTitle, Select, Spinner, StatusPill, Textarea } from '../../components/ui';
import { ProviderSelect, useProvider } from '../../components/ProviderSelect';
import { StageTimeline } from '../pipeline/StageTimeline';
import { Preview3D, type HighlightLayer } from '../preview/Preview3D';
import { RegionPicker } from '../preview/RegionPicker';
import { diffPlans } from '../../lib/diff';
import { planToPreview, scanToPreview } from '../../lib/preview';
import { fullNumber } from '../../lib/format';
import { cn } from '../../lib/cn';

/**
 * Edit mode. Two tools share this tab:
 *  - **Targeted edit** (Milestone 5): pick a region, scan it into the gateway's compact form, then
 *    describe the change in natural language. The gateway reasons over the scan and dispatches diff
 *    ops back to the plugin.
 *  - **Compare two builds**: a plan-level diff of any two jobs/library entries.
 */
export function EditTab(): JSX.Element {
  const { can } = useApp();

  if (!can('edit') && !can('admin')) {
    return <EmptyState icon={<Boxes className="h-6 w-6" />} title="Edit access required" hint="Ask a server admin to grant you the builder 'edit' permission." />;
  }

  return (
    <div className="space-y-4">
      <TargetedEdit />
      <ComparePanel />
    </div>
  );
}

// ------------------------------------------------------------------ targeted edit

function TargetedEdit(): JSX.Element {
  const { api, serverId, can, toast } = useApp();
  const config = useGatewayConfig();
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [prompt, setPrompt] = useState('');
  const [world, setWorld] = useState('');
  const [scan, setScan] = useState<RegionScan | null>(null);
  const [scanning, setScanning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [provider, setProvider] = useProvider();

  const job = useJob(activeJobId);
  const { stages, progress } = useStageTimeline(activeJobId);
  const scanPreview = useMemo(() => scanToPreview(scan), [scan]);

  // A new footprint invalidates the old scan.
  useEffect(() => setScan(null), [bounds]);

  const volume = bounds ? (Math.abs(bounds.max.x - bounds.min.x) + 1) * (Math.abs(bounds.max.y - bounds.min.y) + 1) * (Math.abs(bounds.max.z - bounds.min.z) + 1) : null;

  async function runScan(): Promise<void> {
    if (!serverId || !bounds) return;
    setScanning(true);
    try {
      const s = await api.scanRegion(serverId, { world: world || undefined, region: bounds });
      setScan(s);
      toast('success', 'Region scanned', `${s.features.length} feature(s) · ${fullNumber(s.stats.solidBlocks)} solid blocks`);
    } catch (err) {
      toast('error', 'Could not scan region', err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  }

  async function submit(): Promise<void> {
    if (!serverId || !bounds || !prompt.trim()) return;
    setSubmitting(true);
    try {
      const palette = scan
        ? { entries: scan.palette.filter((p) => p.key !== '_air' && p.block !== 'minecraft:air').map((p) => ({ id: p.key, block: p.block })) }
        : undefined;
      const res = await api.submitEdit(serverId, { prompt: prompt.trim(), world: world || undefined, region: bounds, palette, provider });
      setActiveJobId(res.jobId);
      toast('success', 'Edit queued', 'The gateway scans the region, plans the diff and dispatches it.');
    } catch (err) {
      toast('error', 'Could not submit edit', err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(340px,1fr)_minmax(320px,1.1fr)]">
      <div className="space-y-4">
        <Card>
          <SectionTitle
            title="Edit an existing build"
            hint="Pick the footprint to change, scan it, then describe the edit. Only the touched blocks change."
            right={<StatusPill status={job.data?.status ?? 'queued'} label={job.data ? job.data.status.replace(/_/g, ' ') : 'idle'} dot={Boolean(job.data)} />}
          />
          <div className="space-y-3">
            <Textarea
              rows={3}
              placeholder="e.g. replace the stone walls with deepslate bricks and add windows on the north face"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void submit();
              }}
            />
            <ProviderSelect config={config.data} value={provider} onChange={setProvider} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="World" hint="optional">
                <Input value={world} onChange={(e) => setWorld(e.target.value)} placeholder="world" />
              </Field>
              <Field label="Target" hint={bounds ? 'region min' : 'pick a region'}>
                <Input readOnly value={bounds ? `${bounds.min.x}, ${bounds.min.y}, ${bounds.min.z}` : '—'} className="font-mono text-xs" />
              </Field>
            </div>
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs text-content-muted">
                <ScanSearch className="h-3.5 w-3.5" /> {scan ? `${scan.features.length} feature(s) detected` : 'Scan before editing for best results'}
              </label>
              <div className="flex gap-2">
                <Button variant="subtle" size="sm" loading={scanning} disabled={!bounds || !can('view')} onClick={runScan}>
                  Scan region
                </Button>
                <Button variant="accent" loading={submitting} disabled={!bounds || !prompt.trim() || !can('edit')} onClick={submit}>
                  <Wand2 className="h-3.5 w-3.5" />
                  Apply edit
                </Button>
              </div>
            </div>
            {!can('edit') && <p className="text-[11px] text-amber-300">Your panel role is read-only for this server.</p>}
            {volume != null && (
              <p className="text-[11px] text-content-muted">
                Region volume: <span className="font-mono">{fullNumber(volume)}</span> blocks
              </p>
            )}
          </div>
        </Card>

        <Card>
          <SectionTitle title="Region" hint="Drag to pick the footprint to edit; the anchor is its min corner." />
          <RegionPicker
            value={bounds}
            onChange={setBounds}
            worldMinY={config.data?.behaviour.worldMinY ?? -64}
            worldMaxY={config.data?.behaviour.worldMaxY ?? 320}
          />
          {bounds && (
            <Button variant="subtle" size="sm" className="mt-2" onClick={() => setBounds(null)}>
              Clear region
            </Button>
          )}
        </Card>
      </div>

      <div className="space-y-4">
        <Card>
          <SectionTitle
            title="Scanned structure"
            hint={scan ? `${scan.features.length} semantic feature(s) the editor will target.` : 'Scan the region to see what the AI sees.'}
            right={scan ? <StatusPill status={scan.overhangs.length ? 'warning' : 'ok'} label={scan.overhangs.length ? `${scan.overhangs.length} floating` : 'clean'} /> : undefined}
          />
          {!scan ? (
            <EmptyState icon={<ScanSearch className="h-6 w-6" />} title="Nothing scanned" hint="Draw a region and hit “Scan region” to serialize it into the compact editor context." />
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <Stat label="Blocks" value={fullNumber(scan.stats.solidBlocks)} />
                <Stat label="Height" value={String(scan.stats.height)} />
                <Stat label="Unloaded" value={fullNumber(scan.stats.unloadedColumns)} />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {scan.features.length === 0 ? (
                  <span className="text-xs text-content-muted">No semantic features detected.</span>
                ) : (
                  scan.features.map((f) => (
                    <span key={f.id} className={cn('vb-chip', FEATURE_TONE[f.kind] ?? 'border-line text-content-muted')} title={f.detail ?? f.kind}>
                      {f.id}
                      {f.face ? <span className="ml-1 opacity-60">{f.face}</span> : null}
                    </span>
                  ))
                )}
              </div>
              <div className="h-[300px]">
                <Preview3D preview={scanPreview} className="h-full" />
              </div>
            </div>
          )}
        </Card>

        <Card>
          <SectionTitle title="Pipeline" hint="Live stage events for the latest edit." right={activeJobId ? <span className="font-mono text-[11px] text-content-muted">{activeJobId.slice(0, 8)}</span> : undefined} />
          {activeJobId ? (
            <StageTimeline stages={stages} progress={progress} active />
          ) : (
            <p className="py-6 text-center text-xs text-content-muted">Submit an edit and its scan → diff → verify stages appear here.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="rounded-xl border border-line bg-bg-muted/40 p-2">
      <p className="text-[10px] uppercase tracking-wide text-content-muted">{label}</p>
      <p className="mt-0.5 font-mono text-sm">{value}</p>
    </div>
  );
}

const FEATURE_TONE: Record<string, string> = {
  floor: 'border-stone-500/40 text-stone-300',
  roof: 'border-amber-500/40 text-amber-300',
  wall: 'border-sky-500/40 text-sky-300',
  windows: 'border-cyan-500/40 text-cyan-300',
  door: 'border-violet-500/40 text-violet-300',
  missing_lighting: 'border-amber-500/40 text-amber-300',
  symmetry: 'border-amber-500/40 text-amber-300',
  overhang: 'border-red-500/40 text-red-300',
};

// ------------------------------------------------------------------ compare two builds

type SourceKind = 'job' | 'library';
interface Source {
  kind: SourceKind;
  id: string;
  label: string;
}

interface PlanSourceData {
  plan: BuildPlan | null;
  preview: PlanPreview | null;
  materials: Record<string, number> | null;
  loading: boolean;
}

function usePlanSource(source: Source | null): PlanSourceData {
  const { api } = useApp();
  const [data, setData] = useState<PlanSourceData>({ plan: null, preview: null, materials: null, loading: false });
  useEffect(() => {
    if (!source) {
      setData({ plan: null, preview: null, materials: null, loading: false });
      return;
    }
    let alive = true;
    setData((d) => ({ ...d, loading: true }));
    const load = source.kind === 'job' ? api.getJob(source.id).then((j) => ({ plan: j.plan, preview: j.preview, materials: j.materials })) : api.getLibraryEntry(source.id).then((e) => ({ plan: e.plan, preview: null, materials: null }));
    void load
      .then((r) => alive && setData({ ...r, loading: false }))
      .catch(() => alive && setData({ plan: null, preview: null, materials: null, loading: false }));
    return () => {
      alive = false;
    };
  }, [api, source]);
  return data;
}

function ComparePanel(): JSX.Element {
  const jobs = useJobs(100);
  const library = useLibrary();
  const [sourceA, setSourceA] = useState<Source | null>(null);
  const [sourceB, setSourceB] = useState<Source | null>(null);

  const pool = useMemo<Source[]>(() => {
    const jobSources: Source[] = (jobs.data ?? [])
      .filter((j) => j.status === 'done' && j.blockCount != null)
      .map((j) => ({ kind: 'job', id: j.id, label: `Job ${j.id.slice(0, 8)} — ${j.prompt.slice(0, 32)}` }));
    const libSources: Source[] = (library.data ?? []).map((e) => ({ kind: 'library', id: e.id, label: `Library — ${e.name}` }));
    return [...jobSources, ...libSources];
  }, [jobs.data, library.data]);

  const a = usePlanSource(sourceA);
  const b = usePlanSource(sourceB);

  const diff = useMemo(() => diffPlans(a.plan, b.plan, a.preview, b.preview), [a, b]);

  const highlights = useMemo<HighlightLayer[]>(
    () => [
      { cells: diff.addedCells, color: '#22c55e', opacity: 0.5 },
      { cells: diff.removedCells, color: '#ef4444', opacity: 0.45 },
    ],
    [diff],
  );

  const dirty = diff.addedSections.length + diff.removedSections.length + diff.changedSections.length + diff.paletteAdded.length + diff.paletteRemoved.length + diff.paletteChanged.length;

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle
          title="Compare two builds"
          hint="Pick a base and a target plan. Added cells glow green, removed cells red — rendered from the structural preview."
          right={<StatusPill status={dirty > 0 ? 'warning' : 'done'} label={dirty > 0 ? `${dirty} change${dirty === 1 ? '' : 's'}` : 'identical'} />}
        />
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
          <SourceSelect label="Base (A)" value={sourceA} options={pool} onChange={setSourceA} exclude={sourceB?.id} />
          <Button
            variant="ghost"
            size="sm"
            className="mb-1 justify-self-center"
            onClick={() => {
              setSourceA(sourceB);
              setSourceB(sourceA);
            }}
            aria-label="Swap"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </Button>
          <SourceSelect label="Target (B)" value={sourceB} options={pool} onChange={setSourceB} exclude={sourceA?.id} />
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(320px,1fr)_minmax(320px,1.1fr)]">
        <Card>
          <SectionTitle title="Change summary" hint="Structural + material differences between the two plans." />
          {!sourceA || !sourceB ? (
            <EmptyState icon={<Wand2 className="h-6 w-6" />} title="Pick two sources" hint="Choose a base and a target above to compute the diff." />
          ) : a.loading || b.loading ? (
            <div className="flex justify-center py-10">
              <Spinner className="h-5 w-5 text-accent" />
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <Row label="Sections added" items={diff.addedSections} tone="green" />
              <Row label="Sections removed" items={diff.removedSections} tone="red" />
              <Row label="Sections changed" items={diff.changedSections.map((c) => `${c.id}: ${c.from} → ${c.to}`)} tone="amber" />
              <Row label="Palette added" items={diff.paletteAdded} tone="green" />
              <Row label="Palette removed" items={diff.paletteRemoved} tone="red" />
              <Row label="Palette changed" items={diff.paletteChanged.map((c) => `${c.block}: ${c.from.replace(/^minecraft:/, '')} → ${c.to.replace(/^minecraft:/, '')}`)} tone="amber" />
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2 text-center">
                  <p className="text-[10px] uppercase tracking-wide text-content-muted">Cells added</p>
                  <p className="font-mono text-sm text-emerald-300">{fullNumber(diff.addedCells.length)}</p>
                </div>
                <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-2 text-center">
                  <p className="text-[10px] uppercase tracking-wide text-content-muted">Cells removed</p>
                  <p className="font-mono text-sm text-red-300">{fullNumber(diff.removedCells.length)}</p>
                </div>
              </div>
              <p className="rounded-lg border border-line bg-bg-muted/40 p-2 text-[11px] text-content-muted">
                This view is computed from the gateway’s structural preview, so large builds are sampled. Real region
                edits run through the scanner above.
              </p>
            </div>
          )}
        </Card>

        <Card>
          <SectionTitle title="Highlighted diff" hint="Target plan with changes overlaid." />
          <div className="h-[460px]">
            <Preview3D preview={b.preview ?? planToPreview(b.plan)} highlights={highlights} className="h-full" />
          </div>
        </Card>
      </div>
    </div>
  );
}

function SourceSelect({ label, value, options, onChange, exclude }: { label: string; value: Source | null; options: Source[]; onChange(s: Source | null): void; exclude?: string }): JSX.Element {
  return (
    <label className="space-y-1.5">
      <span className="text-xs font-medium text-content-muted">{label}</span>
      <Select
        value={value ? `${value.kind}:${value.id}` : ''}
        onChange={(e) => {
          const found = options.find((o) => `${o.kind}:${o.id}` === e.target.value) ?? null;
          onChange(found);
        }}
      >
        <option value="">Select…</option>
        {options
          .filter((o) => o.id !== exclude)
          .map((o) => (
            <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>
              {o.label}
            </option>
          ))}
      </Select>
    </label>
  );
}

function Row({ label, items, tone }: { label: string; items: string[]; tone: 'green' | 'red' | 'amber' }): JSX.Element {
  const toneClass = tone === 'green' ? 'border-emerald-500/40 text-emerald-300' : tone === 'red' ? 'border-red-500/40 text-red-300' : 'border-amber-500/40 text-amber-300';
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-content-muted">{label}</p>
      {items.length === 0 ? (
        <p className="text-xs text-content-muted">None.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((x) => (
            <span key={x} className={`vb-chip ${toneClass}`}>
              {x}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
