import { ArrowLeftRight, Boxes, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../state/app';
import { useJobs, useLibrary } from '../../api/hooks';
import type { BuildPlan, PlanPreview } from '../../api/types';
import { Button, Card, EmptyState, SectionTitle, Select, Spinner, StatusPill } from '../../components/ui';
import { Preview3D, type HighlightLayer } from '../preview/Preview3D';
import { diffPlans } from '../../lib/diff';
import { planToPreview } from '../../lib/preview';
import { fullNumber } from '../../lib/format';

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

/**
 * Review & diff. Compare any two plans (finished jobs or saved library builds) and highlight the
 * added / removed voxel cells. Edit *execution* — the region serializer, selectors and critic loop —
 * lands in Milestone 5; this tab is the read-only side of it.
 */
export function EditTab(): JSX.Element {
  const { can } = useApp();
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

  if (!can('edit') && !can('admin')) {
    return <EmptyState icon={<Boxes className="h-6 w-6" />} title="Edit access required" hint="Ask a server admin to grant you the builder 'edit' permission." />;
  }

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
                Voxel-level edits with selectors and the post-placement critic loop arrive in Milestone 5. This view is
                computed from the gateway’s structural preview, so large builds are sampled.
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
