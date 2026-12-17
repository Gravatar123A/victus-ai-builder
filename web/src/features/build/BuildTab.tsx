import { Hammer, Send, Sparkles, Wand2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApp } from '../../state/app';
import { ACTIVE_STATUSES, useGatewayConfig, useJob, useJobs, useStageTimeline } from '../../api/hooks';
import type { Bounds } from '../../api/types';
import { Button, Card, Field, Input, SectionTitle, Select, StatusPill, Textarea } from '../../components/ui';
import { ProviderSelect, useProvider } from '../../components/ProviderSelect';
import { StageTimeline } from '../pipeline/StageTimeline';
import { Preview3D } from '../preview/Preview3D';
import { RegionPicker } from '../preview/RegionPicker';
import { fullNumber } from '../../lib/format';

const PRESETS = [
  'a small medieval cottage with a thatched roof',
  'a tall gothic cathedral with flying buttresses and stained glass',
  'a wooden watchtower on a hill',
  'a Japanese-style garden with a koi pond and a small bridge',
  'a futuristic glass dome observatory',
  'a nether-style fortress of blackstone and lava',
];

export function BuildTab(): JSX.Element {
  const { api, serverId, can, toast } = useApp();
  const config = useGatewayConfig();
  const jobs = useJobs(50);
  const [prompt, setPrompt] = useState('');
  const [world, setWorld] = useState('');
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [continueFrom, setContinueFrom] = useState('');
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [provider, setProvider] = useProvider();

  const job = useJob(activeJobId);
  const { stages, progress } = useStageTimeline(activeJobId);

  const continuable = useMemo(
    () => (jobs.data ?? []).filter((j) => j.status === 'done' && j.blockCount != null).slice(0, 25),
    [jobs.data],
  );

  const volume = bounds ? (Math.abs(bounds.max.x - bounds.min.x) + 1) * (Math.abs(bounds.max.y - bounds.min.y) + 1) * (Math.abs(bounds.max.z - bounds.min.z) + 1) : null;
  const overCap = volume != null && config.data != null && volume > config.data.behaviour.maxBlocksPerJob;

  async function submit(): Promise<void> {
    if (!serverId || !prompt.trim()) return;
    setSubmitting(true);
    try {
      const anchor = bounds ? { x: bounds.min.x, y: bounds.min.y, z: bounds.min.z } : undefined;
      const res = await api.submitBuild(serverId, { prompt: prompt.trim(), world: world || undefined, anchor, continueFrom: continueFrom || undefined, provider });
      setActiveJobId(res.jobId);
      toast('success', 'Build queued', continueFrom ? 'Continuing the selected build.' : 'Watch the pipeline stream below.');
    } catch (err) {
      toast('error', 'Could not submit build', err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(340px,1fr)_minmax(320px,1.1fr)]">
      <div className="space-y-4">
        <Card>
          <SectionTitle
            title="Describe your build"
            hint="Natural language. The AI plans it, builds it in sections, and shows the voxel model before placing."
            right={<StatusPill status={job.data?.status ?? 'queued'} label={job.data ? job.data.status.replace(/_/g, ' ') : 'idle'} dot={Boolean(job.data)} />}
          />
          <div className="space-y-3">
            <Textarea
              rows={5}
              placeholder="e.g. build a huge gothic cathedral with flying buttresses and stained glass"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void submit();
              }}
            />
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  onClick={() => setPrompt(p)}
                  className="rounded-full border border-line px-2.5 py-1 text-[11px] text-content-muted transition hover:border-line-strong hover:text-content"
                >
                  <Sparkles className="mr-1 inline h-3 w-3" />
                  {p.length > 34 ? `${p.slice(0, 34)}…` : p}
                </button>
              ))}
            </div>
            <ProviderSelect config={config.data} value={provider} onChange={setProvider} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="World" hint="optional">
                <Input value={world} onChange={(e) => setWorld(e.target.value)} placeholder="world" />
              </Field>
              <Field label="Target" hint="anchor from region">
                <Input
                  readOnly
                  value={bounds ? `${bounds.min.x}, ${bounds.min.y}, ${bounds.min.z}` : 'player position'}
                  className="font-mono text-xs"
                />
              </Field>
            </div>
            {continuable.length > 0 && (
              <Field label="Continue / expand" hint="optional">
                <Select value={continueFrom} onChange={(e) => setContinueFrom(e.target.value)}>
                  <option value="">Build fresh</option>
                  {continuable.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.prompt.slice(0, 48)} — {fullNumber(j.blockCount ?? 0)} blocks
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {volume != null && (
              <p className="text-[11px] text-content-muted">
                Selected volume: <span className="font-mono">{fullNumber(volume)}</span> blocks
                {overCap && <span className="ml-1 text-amber-300">— exceeds the {fullNumber(config.data?.behaviour.maxBlocksPerJob)} cap</span>}
              </p>
            )}
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs text-content-muted">
                <Wand2 className="h-3.5 w-3.5" /> Estimate shown before running
              </label>
              <Button variant="accent" loading={submitting} disabled={!prompt.trim() || !can('build') || overCap} onClick={submit}>
                <Send className="h-3.5 w-3.5" />
                Build (Ctrl+Enter)
              </Button>
            </div>
            {!can('build') && <p className="text-[11px] text-amber-300">Your panel role is read-only for this server.</p>}
          </div>
        </Card>

        <Card>
          <SectionTitle title="Region" hint="Drag to pick a footprint; the anchor is its min corner. Leave empty to build at the player." />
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
          <SectionTitle title="Pipeline" hint="Live stage events streamed from the gateway." right={activeJobId ? <span className="font-mono text-[11px] text-content-muted">{activeJobId.slice(0, 8)}</span> : undefined} />
          {activeJobId ? (
            <>
              <StageTimeline stages={stages} progress={progress} active={Boolean(job.data && ACTIVE_STATUSES.has(job.data.status))} />
              {job.data?.error && <p role="alert" className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{job.data.error}</p>}
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-content-muted">
              <Hammer className="h-6 w-6" />
              <p className="text-sm font-medium text-content">Nothing building yet</p>
              <p className="max-w-xs text-xs">Submit a prompt and the stages will light up here in real time.</p>
            </div>
          )}
        </Card>

        <Card>
          <SectionTitle title="Live voxel preview" hint="Structural approximation streamed before placement." />
          <div className="h-[420px]">
            <Preview3D preview={job.data?.preview ?? null} className="h-full" />
          </div>
        </Card>
      </div>
    </div>
  );
}
