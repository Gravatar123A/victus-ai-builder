import { motion } from 'framer-motion';
import { compactNumber, fullNumber } from '../../lib/format';
import { cn } from '../../lib/cn';

/** A labelled quota meter: used / limit, with a colour ramp as it fills. */
export function QuotaMeter({
  label,
  used,
  limit,
  format = compactNumber,
}: {
  label: string;
  used: number;
  limit: number;
  format?: (n: number) => string;
}): JSX.Element {
  const pct = limit > 0 ? Math.min(1, used / limit) : 0;
  const tone = pct >= 0.9 ? 'bg-red-500' : pct >= 0.7 ? 'bg-amber-500' : 'bg-accent';
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-content-muted">{label}</span>
        <span className="font-mono">
          {format(used)} <span className="text-content-muted">/ {format(limit)}</span>
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-bg-muted/80">
        <motion.div
          className={cn('h-full rounded-full', tone)}
          initial={{ width: 0 }}
          animate={{ width: `${Math.max(2, Math.round(pct * 100))}%` }}
          transition={{ type: 'spring', stiffness: 120, damping: 22 }}
        />
      </div>
      <p className="mt-0.5 text-[10px] text-content-muted">{(pct * 100).toFixed(pct < 0.1 ? 1 : 0)}% used</p>
    </div>
  );
}

/** A compact bar breakdown for token categories. */
export function UsageBars({ items }: { items: { label: string; value: number; color: string }[] }): JSX.Element {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="space-y-2">
      {items.map((i) => (
        <div key={i.label}>
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-content-muted">{i.label}</span>
            <span className="font-mono">{fullNumber(i.value)}</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg-muted/70">
            <motion.div
              className="h-full rounded-full"
              style={{ background: i.color }}
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(2, Math.round((i.value / max) * 100))}%` }}
              transition={{ type: 'spring', stiffness: 120, damping: 22 }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * A daily token/cost sparkline. The gateway exposes monthly aggregates only, so this renders the
 * per-month series it *does* have (one point per period) and is honest about the granularity.
 */
export function UsageSparkline({ points, color = 'rgb(var(--vb-accent))' }: { points: { label: string; value: number }[]; color?: string }): JSX.Element {
  const w = 320;
  const h = 64;
  const max = Math.max(1, ...points.map((p) => p.value));
  const step = points.length > 1 ? w / (points.length - 1) : w;
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${i * step} ${h - (p.value / max) * (h - 8) - 4}`).join(' ');
  const area = `${path} L ${(points.length - 1) * step} ${h} L 0 ${h} Z`;
  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-16 w-full" preserveAspectRatio="none" role="img" aria-label="Usage trend">
        <defs>
          <linearGradient id="vb-spark" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#vb-spark)" />
        <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <div className="flex justify-between text-[10px] text-content-muted">
        {points.map((p) => (
          <span key={p.label}>{p.label}</span>
        ))}
      </div>
    </div>
  );
}

/** A simple donut for the used/remaining split. */
export function UsageDonut({ used, limit, label }: { used: number; limit: number; label: string }): JSX.Element {
  const pct = limit > 0 ? Math.min(1, used / limit) : 0;
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgb(var(--vb-border-strong) / 0.14)" strokeWidth="7" />
        <motion.circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="rgb(var(--vb-accent))"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - pct) }}
          transition={{ type: 'spring', stiffness: 100, damping: 20 }}
        />
      </svg>
      <div>
        <p className="text-xs text-content-muted">{label}</p>
        <p className="font-mono text-lg">{Math.round(pct * 100)}%</p>
      </div>
    </div>
  );
}
