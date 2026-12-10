import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/app';
import { NAV, type TabId } from '../features/nav';
import { cn } from '../lib/cn';

interface Command {
  id: string;
  label: string;
  hint?: string;
  group: string;
  run(): void;
}

export function CommandPalette({ open, onClose, onNavigate }: { open: boolean; onClose(): void; onNavigate(tab: TabId): void }): JSX.Element {
  const { setMode, mode, accent, setAccent, can, api, serverId, toast, t } = useApp();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const commands = useMemo<Command[]>(() => {
    const nav: Command[] = NAV.filter((n) => !n.permission || can(n.permission) || can('admin')).map((n) => ({
      id: `nav:${n.id}`,
      label: t(n.labelKey),
      hint: t(n.hintKey),
      group: t('palette.group.navigate'),
      run: () => onNavigate(n.id),
    }));
    const extras: Command[] = [
      {
        id: 'theme:mode',
        label: t('palette.themeSwitch', { mode: mode === 'dark' ? 'light' : 'dark' }),
        group: t('palette.group.appearance'),
        run: () => setMode(mode === 'dark' ? 'light' : 'dark'),
      },
      {
        id: 'theme:accent',
        label: t('palette.cycleAccent'),
        group: t('palette.group.appearance'),
        run: () => {
          const order = ['violet', 'cyan', 'emerald', 'rose', 'amber', 'blue'] as const;
          const i = order.indexOf(accent as (typeof order)[number]);
          setAccent(order[(i + 1) % order.length]!);
        },
      },
    ];
    if (can('admin') && serverId) {
      extras.push({
        id: 'jobs:stop-all',
        label: t('palette.stopAll'),
        group: t('palette.group.danger'),
        run: () => {
          void api.stopAll(serverId).then(() => toast('warning', t('toast.stopAllSent')));
        },
      });
    }
    return [...nav, ...extras];
  }, [can, api, serverId, toast, onNavigate, mode, setMode, accent, setAccent, t]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q));
  }, [commands, query]);

  useEffect(() => setIndex(0), [query, open]);
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 40);
    else setQuery('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setIndex((i) => Math.min(filtered.length - 1, i + 1));
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      }
      if (e.key === 'Enter') {
        const cmd = filtered[index];
        if (cmd) {
          cmd.run();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, index, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[12vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t('palette.dialog')}
            className="vb-card relative z-10 w-full max-w-xl overflow-hidden p-0"
            initial={{ scale: 0.97, y: -10, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.98, opacity: 0 }}
          >
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <Search className="h-4 w-4 text-content-muted" aria-hidden />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('palette.placeholder')}
                className="w-full bg-transparent text-sm outline-none placeholder:text-content-muted"
                aria-label={t('palette.search')}
              />
              <kbd className="rounded border border-line px-1 text-[10px] text-content-muted">Esc</kbd>
            </div>
            <div className="max-h-[50vh] overflow-y-auto vb-scroll p-2" role="listbox" aria-label={t('palette.dialog')}>
              {filtered.length === 0 && <p className="px-3 py-6 text-center text-xs text-content-muted">{t('palette.noMatches')}</p>}
              {filtered.map((c, i) => (
                <button
                  key={c.id}
                  role="option"
                  aria-selected={i === index}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => {
                    c.run();
                    onClose();
                  }}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition',
                    i === index ? 'bg-bg-muted/80 text-content' : 'text-content-muted hover:bg-bg-muted/40',
                  )}
                >
                  <span className="w-20 shrink-0 text-[10px] uppercase tracking-wide text-content-muted">{c.group}</span>
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="hidden truncate text-[11px] text-content-muted sm:block">{c.hint}</span>}
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden />
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
