import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useApp } from './state/app';
import { NAV, type TabId } from './features/nav';
import { Sidebar, TopBar, Brand } from './components/layout';
import { CommandPalette } from './components/CommandPalette';
import { Toaster } from './components/toaster';
import { BuildTab } from './features/build/BuildTab';
import { JobsTab } from './features/jobs/JobsTab';
import { HistoryTab } from './features/history/HistoryTab';
import { LibraryTab } from './features/library/LibraryTab';
import { EditTab } from './features/edit/EditTab';
import { SettingsTab } from './features/settings/SettingsTab';
import { LogsTab } from './features/logs/LogsTab';
import { Spinner } from './components/ui';
import { cn } from './lib/cn';

export function App(): JSX.Element {
  const { can, serversLoading, serverId, connection } = useApp();
  const [tab, setTab] = useState<TabId>('build');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const visibleTabs = useMemo(() => NAV.filter((n) => !n.permission || can(n.permission) || can('admin')).map((n) => n.id), [can]);

  // If the active tab becomes unavailable (permissions changed), fall back to the first visible one.
  useEffect(() => {
    if (visibleTabs.length && !visibleTabs.includes(tab)) setTab(visibleTabs[0]!);
  }, [visibleTabs, tab]);

  // Ctrl/Cmd-K opens the palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navigate = (next: TabId) => {
    setTab(next);
    setDrawerOpen(false);
  };

  return (
    <div className="flex h-full min-h-0 bg-bg-base text-content">
      <Sidebar tab={tab} onTab={navigate} />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenPalette={() => setPaletteOpen(true)} onOpenNav={() => setDrawerOpen(true)} />

        <main className="min-h-0 flex-1 overflow-y-auto vb-scroll p-4">
          {serversLoading && !serverId ? (
            <div className="flex h-full items-center justify-center">
              <Spinner className="h-6 w-6 text-accent" />
            </div>
          ) : !serverId ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <p className="text-sm font-medium">No server selected</p>
              <p className="max-w-sm text-xs text-content-muted">
                {connection === 'closed'
                  ? 'The gateway is unreachable. Check the gateway URL and your panel token.'
                  : 'This account has no builder-enabled servers yet.'}
              </p>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[1400px]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={tab}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.18 }}
                >
                  <TabView tab={tab} onNavigate={navigate} />
                </motion.div>
              </AnimatePresence>
            </div>
          )}
        </main>
      </div>

      {/* mobile navigation drawer */}
      <AnimatePresence>
        {drawerOpen && (
          <motion.div className="fixed inset-0 z-50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
            <motion.div
              className="absolute left-0 top-0 h-full w-64 border-r border-line bg-bg-elevated/95 p-4 backdrop-blur-glass"
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 300, damping: 32 }}
            >
              <div className="mb-4 flex items-center justify-between">
                <Brand />
                <button className="rounded-lg p-1 text-content-muted hover:text-content" onClick={() => setDrawerOpen(false)} aria-label="Close navigation">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="flex flex-col gap-1" aria-label="Sections">
                {NAV.filter((n) => !n.permission || can(n.permission) || can('admin')).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => navigate(item.id)}
                      className={cn(
                        'flex items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition',
                        tab === item.id ? 'bg-bg-muted/80 text-content' : 'text-content-muted hover:text-content',
                      )}
                    >
                      <Icon className={cn('h-4 w-4', tab === item.id && 'text-accent')} />
                      <span>
                        <span className="block font-medium">{item.label}</span>
                        <span className="block text-[11px] text-content-muted">{item.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </nav>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={navigate} />
      <Toaster />
    </div>
  );
}

function TabView({ tab, onNavigate }: { tab: TabId; onNavigate(t: TabId): void }): JSX.Element {
  switch (tab) {
    case 'build':
      return <BuildTab />;
    case 'jobs':
      return <JobsTab />;
    case 'history':
      return <HistoryTab onOpenLibrary={() => onNavigate('library')} />;
    case 'library':
      return <LibraryTab />;
    case 'edit':
      return <EditTab />;
    case 'settings':
      return <SettingsTab />;
    case 'logs':
      return <LogsTab />;
    default:
      return <BuildTab />;
  }
}
