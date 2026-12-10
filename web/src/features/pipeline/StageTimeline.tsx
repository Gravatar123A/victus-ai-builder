import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Circle, Loader2, MinusCircle } from 'lucide-react';
import type { StageTimelineEntry, StageStatus } from '../../api/types';
import { cn } from '../../lib/cn';
import { titleCase } from '../../lib/format';

const ICONS: Record<StageStatus, { icon: typeof Circle; tone: string }> = {
  running: { icon: Loader2, tone: 'text-accent' },
  ok: { icon: CheckCircle2, tone: 'text-emerald-400' },
  warning: { icon: AlertTriangle, tone: 'text-amber-400' },
  error: { icon: AlertTriangle, tone: 'text-red-400' },
  info: { icon: Circle, tone: 'text-content-muted' },
};

const KNOWN_STAGES = ['routing', 'planning', 'sections', 'validating', 'estimating', 'previewing', 'awaiting_approval', 'executing', 'verifying', 'done'];

/**
 * The streaming stage timeline. Each pipeline stage is a row that resolves from `running` to
 * `ok`/`warning`/`error` as live WS events arrive.
 */
export function StageTimeline({ stages, progress, active }: { stages: StageTimelineEntry[]; progress?: number | null; active?: boolean }): JSX.Element {
  const byStage = new Map<string, StageTimelineEntry>();
  for (const s of stages) byStage.set(s.stage, s);
  for (const stage of KNOWN_STAGES) byStage.set(stage, byStage.get(stage) ?? { stage, status: 'info', at: 0 });

  const rows = [...byStage.values()].filter((s) => KNOWN_STAGES.includes(s.stage));

  return (
    <ol className="relative space-y-1 pl-1" aria-label="Pipeline stages">
      {rows.map((row, i) => {
        const meta = ICONS[row.status];
        const Icon = meta.icon;
        const dim = row.status === 'info';
        return (
          <motion.li
            key={row.stage}
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.015 }}
            className={cn('flex items-center gap-3 rounded-lg px-2.5 py-2', !dim && 'bg-bg-muted/40')}
          >
            <Icon className={cn('h-4 w-4 shrink-0', meta.tone, row.status === 'running' && 'animate-spin')} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-3">
                <span className={cn('text-sm', dim ? 'text-content-muted' : 'font-medium')}>{titleCase(row.stage)}</span>
                {row.detail && <span className="truncate text-[11px] text-content-muted">{row.detail}</span>}
              </div>
              {row.stage === 'executing' && progress != null && (
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-bg-muted">
                  <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              )}
            </div>
            {row.status === 'info' && active && <MinusCircle className="h-3.5 w-3.5 text-content-muted/50" />}
          </motion.li>
        );
      })}
    </ol>
  );
}
