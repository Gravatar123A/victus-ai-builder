import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import {
  forwardRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../lib/cn';

// ---------------------------------------------------------------------------- Button

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'accent' | 'ghost' | 'subtle' | 'danger';
  size?: 'sm' | 'md';
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'ghost', size = 'md', loading, children, disabled, ...rest },
  ref,
) {
  const variants = {
    accent: 'vb-btn-accent',
    ghost: 'vb-btn-ghost',
    subtle: 'vb-btn text-content-muted hover:bg-bg-muted/60',
    danger: 'vb-btn border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20',
  } as const;
  return (
    <button
      ref={ref}
      className={cn(variants[variant], size === 'sm' && 'px-2.5 py-1.5 text-xs', className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <Spinner className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
});

// ---------------------------------------------------------------------------- Card

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & Record<string, unknown>) {
  return (
    <div className={cn('vb-card p-4', className)} {...rest}>
      {children}
    </div>
  );
}

export function SectionTitle({ title, hint, right }: { title: string; hint?: string; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-content-muted">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

// ---------------------------------------------------------------------------- Badge / status

const STATUS_STYLES: Record<string, string> = {
  done: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  executing: 'border-accent/50 bg-accent/10 text-accent',
  building: 'border-accent/50 bg-accent/10 text-accent',
  planning: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  previewing: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  validating: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  verifying: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  awaiting_approval: 'border-amber-500/50 bg-amber-500/10 text-amber-300',
  queued: 'border-line-strong bg-bg-muted/60 text-content-muted',
  failed: 'border-red-500/40 bg-red-500/10 text-red-300',
  cancelled: 'border-line-strong bg-bg-muted/60 text-content-muted',
  running: 'border-accent/50 bg-accent/10 text-accent',
  ok: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  warning: 'border-amber-500/50 bg-amber-500/10 text-amber-300',
  error: 'border-red-500/40 bg-red-500/10 text-red-300',
  info: 'border-line-strong bg-bg-muted/60 text-content-muted',
};

export function StatusPill({ status, label, dot = true }: { status: string; label?: string; dot?: boolean }) {
  const style = STATUS_STYLES[status] ?? 'border-line bg-bg-muted/60 text-content-muted';
  const active = status === 'running' || status === 'executing' || status === 'building' || status === 'planning';
  return (
    <span className={cn('vb-chip', style)}>
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full bg-current', active && 'animate-pulse-glow')} />}
      {label ?? status.replace(/_/g, ' ')}
    </span>
  );
}

// ---------------------------------------------------------------------------- inputs

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn('vb-input', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn('vb-input resize-none', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cn('vb-input appearance-none', className)} {...rest}>
      {children}
    </select>
  );
});

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-center justify-between text-xs font-medium text-content-muted">
        {label}
        {hint && <span className="text-[10px] opacity-70">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange(v: boolean): void; label?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-full border transition disabled:opacity-50',
        checked ? 'border-accent/60 bg-accent/40' : 'border-line-strong bg-bg-muted/70',
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 h-3.5 w-3.5 rounded-full bg-content transition-all',
          checked ? 'left-[18px]' : 'left-0.5',
        )}
      />
    </button>
  );
}

// ---------------------------------------------------------------------------- feedback

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn('animate-spin', className)} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle className="opacity-20" cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" />
      <path className="opacity-90" d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function ProgressBar({ value, className, indeterminate }: { value?: number; className?: string; indeterminate?: boolean }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-bg-muted/80', className)}>
      {indeterminate ? (
        <div className="h-full w-1/3 animate-shimmer bg-accent" style={{ backgroundImage: 'linear-gradient(90deg, transparent, rgb(var(--vb-accent)), transparent)' }} />
      ) : (
        <motion.div
          className="h-full rounded-full bg-accent"
          initial={false}
          animate={{ width: `${Math.round((value ?? 0) * 100)}%` }}
          transition={{ type: 'spring', stiffness: 160, damping: 26 }}
        />
      )}
    </div>
  );
}

export function EmptyState({ icon, title, hint, action }: { icon?: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line px-6 py-12 text-center">
      {icon && <div className="text-content-muted">{icon}</div>}
      <div>
        <p className="text-sm font-medium">{title}</p>
        {hint && <p className="mt-1 max-w-sm text-xs text-content-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose(): void; title: string; children: ReactNode; wide?: boolean }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={cn('vb-card relative z-10 max-h-[85vh] w-full overflow-y-auto vb-scroll p-5', wide ? 'max-w-3xl' : 'max-w-lg')}
            initial={{ scale: 0.96, y: 12, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.97, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{title}</h3>
              <button className="rounded-lg p-1 text-content-muted hover:text-content" onClick={onClose} aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; icon?: ReactNode; badge?: number }[]; value: T; onChange(v: T): void }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto vb-scroll">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            'relative flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition',
            value === t.id ? 'text-content' : 'text-content-muted hover:text-content',
          )}
        >
          {value === t.id && <motion.span layoutId="tab-underline" className="absolute inset-0 rounded-lg bg-bg-muted/80" />}
          <span className="relative flex items-center gap-1.5">
            {t.icon}
            {t.label}
            {t.badge ? <span className="rounded-full bg-accent/25 px-1.5 text-[10px] text-accent">{t.badge}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}
