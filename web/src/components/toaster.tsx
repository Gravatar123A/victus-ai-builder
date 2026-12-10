import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useApp } from '../state/app';
import { cn } from '../lib/cn';
import { Spinner } from './ui';

const TOAST_ICON = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
} as const;

const TOAST_TONE = {
  info: 'border-sky-500/40 text-sky-300',
  success: 'border-emerald-500/40 text-emerald-300',
  warning: 'border-amber-500/40 text-amber-300',
  error: 'border-red-500/40 text-red-300',
} as const;

export function Toaster(): JSX.Element {
  const { toasts, dismissToast, t } = useApp();
  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,360px)] flex-col gap-2"
    >
      <AnimatePresence>
        {toasts.map((t2) => {
          const Icon = TOAST_ICON[t2.kind];
          return (
            <motion.div
              key={t2.id}
              role={t2.kind === 'error' ? 'alert' : 'status'}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24 }}
              className={cn('vb-card pointer-events-auto flex items-start gap-3 border p-3', TOAST_TONE[t2.kind])}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-content">{t2.title}</p>
                {t2.body && <p className="mt-0.5 break-words text-xs text-content-muted">{t2.body}</p>}
              </div>
              <button className="rounded-md p-0.5 text-content-muted hover:text-content" onClick={() => dismissToast(t2.id)} aria-label={t('toast.dismiss')}>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

export function BusyOverlay({ label }: { label: string }): JSX.Element {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-bg-base/60 backdrop-blur-sm"
    >
      <div className="flex items-center gap-2 text-xs text-content-muted">
        <Spinner className="h-4 w-4 text-accent" />
        {label}
      </div>
    </motion.div>
  );
}
