import { AnimatePresence, motion } from 'framer-motion';
import { Boxes, Download, Library as LibraryIcon, Palette, Plus, Trash2, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useApp } from '../../state/app';
import { useJobs, useLibrary } from '../../api/hooks';
import type { BuildPlan, LibraryEntry } from '../../api/types';
import { Button, Card, EmptyState, Field, Input, Modal, SectionTitle, Select, Spinner, StatusPill } from '../../components/ui';
import { Preview3D } from '../preview/Preview3D';
import { planToPreview } from '../../lib/preview';
import { blockColor } from '../../lib/palette';
import { STYLE_PRESETS } from '../../lib/presets';
import { fullNumber, relativeTime } from '../../lib/format';
import { cn } from '../../lib/cn';

/** The build library / gallery: saved plans, save-from-job, DSL import and export. */
export function LibraryTab(): JSX.Element {
  const { api, serverId, can, toast } = useApp();
  const library = useLibrary();
  const jobs = useJobs(100);
  const [query, setQuery] = useState('');
  const [styleFilter, setStyleFilter] = useState('');
  const [detail, setDetail] = useState<LibraryEntry | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const styles = useMemo(() => [...new Set((library.data ?? []).map((e) => e.style).filter(Boolean) as string[])], [library.data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (library.data ?? []).filter((e) => {
      if (styleFilter && e.style !== styleFilter) return false;
      if (!q) return true;
      return e.name.toLowerCase().includes(q) || (e.style ?? '').toLowerCase().includes(q) || e.tags.some((t) => t.toLowerCase().includes(q));
    });
  }, [library.data, query, styleFilter]);

  function download(entry: LibraryEntry): void {
    const blob = api.exportPlan(entry.plan);
    triggerDownload(blob, `${slug(entry.name)}.vbuild.json`);
    toast('success', 'Exported', 'A DSL document the plugin’s /vbuild import accepts.');
  }

  async function remove(entry: LibraryEntry): Promise<void> {
    setBusyId(entry.id);
    try {
      await api.deleteLibraryEntry(entry.id);
      toast('success', 'Deleted', entry.name);
      setDetail(null);
      await library.reload();
    } catch (err) {
      toast('error', 'Could not delete', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onImportFile(file: File): Promise<void> {
    if (!serverId) return;
    try {
      const text = await file.text();
      const plan = JSON.parse(text) as BuildPlan;
      if (!plan.dsl && !plan.sections && !plan.ops) throw new Error('not a Build DSL document');
      const name = file.name.replace(/\.(vbuild\.)?json$/i, '') || 'Imported build';
      await api.saveLibraryFromPlan(serverId, { name, plan, style: plan.meta?.style, tags: ['imported'] });
      toast('success', 'Imported', name);
      await library.reload();
    } catch (err) {
      toast('error', 'Import failed', err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle
          title="Build library"
          hint="Saved plans you can re-apply, clone or export. `.schem` binary files are read by the plugin; this view imports/exports the Build DSL JSON."
          right={
            <div className="flex items-center gap-2">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, style, tag…"
                className="w-44 py-1 text-xs"
                aria-label="Search library"
              />
              <Select value={styleFilter} onChange={(e) => setStyleFilter(e.target.value)} className="py-1 text-xs" aria-label="Filter by style">
                <option value="">All styles</option>
                {styles.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
              {can('build') && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
                    <Upload className="h-3.5 w-3.5" /> Import
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void onImportFile(f);
                      e.target.value = '';
                    }}
                  />
                  <Button size="sm" variant="accent" onClick={() => setSaveOpen(true)}>
                    <Plus className="h-3.5 w-3.5" /> Save build
                  </Button>
                </>
              )}
            </div>
          }
        />

        {library.loading && !library.data ? (
          <div className="flex justify-center py-12">
            <Spinner className="h-5 w-5 text-accent" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<LibraryIcon className="h-6 w-6" />}
            title={library.data?.length ? 'No matches' : 'Nothing saved yet'}
            hint={library.data?.length ? 'Adjust the search or style filter.' : 'Finish a build, then save it here as a reusable stamp.'}
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <AnimatePresence>
              {filtered.map((entry) => (
                <motion.li key={entry.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }}>
                  <button
                    onClick={() => setDetail(entry)}
                    className="group w-full overflow-hidden rounded-2xl border border-line bg-bg-muted/30 p-3 text-left transition hover:border-line-strong hover:shadow-glow"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{entry.name}</p>
                        <p className="mt-0.5 text-[11px] text-content-muted">
                          {entry.style ?? 'no style'} · {fullNumber(entry.blockCount)} blocks
                        </p>
                      </div>
                      {entry.style && <StatusPill status="info" label={entry.style} dot={false} />}
                    </div>
                    {entry.tags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {entry.tags.map((t) => (
                          <span key={t} className="rounded-full border border-line px-1.5 py-0.5 text-[10px] text-content-muted">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="mt-2 text-[10px] text-content-muted">saved {relativeTime(entry.createdAt)}</p>
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Card>

      <LibraryDetail entry={detail} onClose={() => setDetail(null)} onExport={download} onDelete={remove} busy={busyId === detail?.id} />

      <SaveBuildModal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        onSaved={async () => {
          setSaveOpen(false);
          await library.reload();
        }}
        jobs={(jobs.data ?? []).filter((j) => j.status === 'done' && j.blockCount != null)}
      />
    </div>
  );
}

function LibraryDetail({
  entry,
  onClose,
  onExport,
  onDelete,
  busy,
}: {
  entry: LibraryEntry | null;
  onClose(): void;
  onExport(e: LibraryEntry): void;
  onDelete(e: LibraryEntry): Promise<void>;
  busy: boolean;
}): JSX.Element {
  const { can } = useApp();
  return (
    <Modal open={Boolean(entry)} onClose={onClose} title={entry?.name ?? 'Build'} wide>
      {entry && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {entry.style && <StatusPill status="info" label={`style: ${entry.style}`} dot={false} />}
              <span className="text-xs text-content-muted">{fullNumber(entry.blockCount)} blocks</span>
              <span className="text-xs text-content-muted">· saved {relativeTime(entry.createdAt)}</span>
            </div>
            {entry.plan.meta?.name && <p className="text-sm font-medium">{entry.plan.meta.name}</p>}
            {entry.plan.meta?.intent && <p className="text-xs text-content-muted">intent: {entry.plan.meta.intent}</p>}

            <div>
              <p className="mb-1 text-xs font-medium text-content-muted">Palette</p>
              <ul className="space-y-1">
                {(entry.plan.palette?.entries ?? []).map((p) => (
                  <li key={p.id} className="flex items-center justify-between text-xs">
                    <span className="font-mono">{p.id}</span>
                    <span className="text-content-muted">{p.block.replace(/^minecraft:/, '')}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-1 text-xs font-medium text-content-muted">Sections</p>
              <div className="flex flex-wrap gap-1.5">
                {(entry.plan.sections ?? []).map((s) => (
                  <span key={s.id} className="vb-chip border-line text-content-muted">
                    {s.id} · {s.kind}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="space-y-3">
            <div className="h-64">
              <Preview3D preview={planToPreview(entry.plan)} className="h-full" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Button variant="ghost" size="sm" onClick={() => onExport(entry)}>
                <Download className="h-3.5 w-3.5" /> Export DSL
              </Button>
              {can('build') && (
                <Button variant="danger" size="sm" loading={busy} onClick={() => void onDelete(entry)}>
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function SaveBuildModal({ open, onClose, onSaved, jobs }: { open: boolean; onClose(): void; onSaved(): Promise<void>; jobs: { id: string; prompt: string; blockCount: number | null }[] }): JSX.Element {
  const { api, serverId, toast } = useApp();
  const [fromJobId, setFromJobId] = useState('');
  const [name, setName] = useState('');
  const [tags, setTags] = useState('');
  const [preset, setPreset] = useState(STYLE_PRESETS[0]!.id);
  const [saving, setSaving] = useState(false);

  async function save(): Promise<void> {
    if (!serverId || !fromJobId || !name.trim()) return;
    setSaving(true);
    try {
      await api.saveLibraryFromJob(serverId, {
        fromJobId,
        name: name.trim(),
        tags: [...tags.split(',').map((t) => t.trim()).filter(Boolean), presetByIdSafe(preset)].filter((t): t is string => Boolean(t)),
      });
      toast('success', 'Saved to library', name.trim());
      setName('');
      setTags('');
      await onSaved();
    } catch (err) {
      toast('error', 'Could not save', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Save a finished build">
      <div className="space-y-3">
        <Field label="Finished job" hint={`${jobs.length} available`}>
          <Select value={fromJobId} onChange={(e) => setFromJobId(e.target.value)}>
            <option value="">Select a completed build…</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.id.slice(0, 8)} — {j.prompt.slice(0, 48)} ({fullNumber(j.blockCount)})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Village Cottage A" />
        </Field>
        <Field label="Style preset" hint="adds a tag">
          <Select value={preset} onChange={(e) => setPreset(e.target.value)}>
            {STYLE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="custom">custom</option>
          </Select>
        </Field>
        <Field label="Extra tags" hint="comma-separated">
          <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="village, roof-ideas" />
        </Field>
        {jobs.length === 0 && <p className="text-[11px] text-amber-300">No completed builds to save yet.</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="accent" loading={saving} disabled={!fromJobId || !name.trim()} onClick={save}>
            <Boxes className="h-3.5 w-3.5" /> Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** A lightweight Style editor used by the library detail and the build tab (palette preview). */
export function StyleEditor({ value, onChange }: { value: string; onChange(styleId: string): void }): JSX.Element {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {STYLE_PRESETS.map((p) => (
        <button
          key={p.id}
          onClick={() => onChange(p.id)}
          className={cn(
            'rounded-xl border px-3 py-2 text-left transition',
            value === p.id ? 'border-accent/50 bg-accent/5' : 'border-line hover:border-line-strong',
          )}
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <Palette className="h-3.5 w-3.5 text-accent" />
              {p.name}
            </span>
            <span className="flex gap-1">
              {p.palette.slice(0, 5).map((e) => (
                <span key={e.id} className="h-3 w-3 rounded-sm border border-line" style={{ background: swatch(e.block) }} />
              ))}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-content-muted">{p.description}</p>
        </button>
      ))}
    </div>
  );
}

function presetByIdSafe(id: string): string | null {
  return STYLE_PRESETS.some((p) => p.id === id) ? id : null;
}

function swatch(block: string): string {
  return blockColor(block);
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'build';
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
