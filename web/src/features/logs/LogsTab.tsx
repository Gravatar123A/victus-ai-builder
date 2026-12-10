import { Pause, Play, ScrollText, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLiveLog } from '../../api/hooks';
import { useApp } from '../../state/app';
import type { PanelWsMessage } from '../../api/types';
import { Button, Card, EmptyState, Input, SectionTitle } from '../../components/ui';
import { cn } from '../../lib/cn';

const TONE: { match: (t: string) => boolean; cls: string }[] = [
  { match: (t) => t.includes('error') || t.includes('failed'), cls: 'text-red-300' },
  { match: (t) => t.includes('cancel') || t.includes('stopped'), cls: 'text-amber-300' },
  { match: (t) => t.includes('result') || t.includes('done'), cls: 'text-emerald-300' },
  { match: (t) => t.startsWith('job'), cls: 'text-sky-300' },
  { match: (t) => t === 'stage', cls: 'text-accent' },
];

/** Raw live event stream from the panel socket, for debugging and support. */
export function LogsTab(): JSX.Element {
  const { connection } = useApp();
  const log = useLiveLog(500);
  const [paused, setPaused] = useState(false);
  const [frozen, setFrozen] = useState<PanelWsMessage[]>([]);
  const [filter, setFilter] = useState('');

  const entries = paused ? frozen : log.entries;

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.type.toLowerCase().includes(q) || (e.stage ?? '').toLowerCase().includes(q) || JSON.stringify(e).toLowerCase().includes(q));
  }, [entries, filter]);

  return (
    <Card className="flex h-[78vh] flex-col">
      <SectionTitle
        title="Live log"
        hint={`${filtered.length} event${filtered.length === 1 ? '' : 's'} · socket ${connection}`}
        right={
          <div className="flex items-center gap-2">
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter type or text…" className="w-48 py-1 text-xs" aria-label="Filter log" />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (paused) setPaused(false);
                else {
                  setFrozen(log.entries);
                  setPaused(true);
                }
              }}
            >
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {paused ? 'Resume' : 'Pause'}
            </Button>
            <Button size="sm" variant="ghost" onClick={log.clear}>
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </Button>
          </div>
        }
      />

      {filtered.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState icon={<ScrollText className="h-6 w-6" />} title="No events yet" hint="Live stage, progress and result messages appear here as they arrive." />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto vb-scroll rounded-xl border border-line bg-bg-base/40 font-mono text-[11px] leading-relaxed">
          {filtered.map((e, i) => (
            <LogRow key={`${i}-${e.type}`} msg={e} />
          ))}
        </div>
      )}
    </Card>
  );
}

function LogRow({ msg }: { msg: PanelWsMessage }): JSX.Element {
  const [open, setOpen] = useState(false);
  const tone = TONE.find((t) => t.match(msg.type))?.cls ?? 'text-content-muted';
  const time = new Date().toLocaleTimeString();
  const summary = [msg.stage, msg.status, msg.detail].filter(Boolean).join(' · ');
  return (
    <div className="border-b border-line/50 px-3 py-1.5 last:border-0">
      <button className="flex w-full items-start gap-3 text-left" onClick={() => setOpen((o) => !o)}>
        <span className="shrink-0 text-content-muted/70">{time}</span>
        <span className={cn('shrink-0 font-semibold', tone)}>{msg.type}</span>
        {msg.id && <span className="shrink-0 text-content-muted">{msg.id.slice(0, 8)}</span>}
        <span className="min-w-0 flex-1 truncate text-content-muted">{summary}</span>
      </button>
      {open && (
        <pre className="mt-1 overflow-x-auto rounded-lg bg-bg-muted/50 p-2 text-[10px] text-content-muted">{JSON.stringify(msg, null, 2)}</pre>
      )}
    </div>
  );
}
