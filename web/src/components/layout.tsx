import { motion } from 'framer-motion';
import { Command, Moon, OctagonX, Server as ServerIcon, Sun, Wifi, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../state/app';
import { cn } from '../lib/cn';
import { NAV, type TabId } from '../features/nav';
import { Button, Select } from './ui';
import type { ConnectionState } from '../api/ws';

export function ConnectionBadge({ state }: { state: ConnectionState }): JSX.Element {
  const { t } = useApp();
  const map = {
    open: { label: t('layout.status.live'), icon: Wifi, tone: 'text-emerald-300 border-emerald-500/40' },
    connecting: { label: t('layout.status.connecting'), icon: Wifi, tone: 'text-amber-300 border-amber-500/40' },
    closed: { label: t('layout.status.offline'), icon: WifiOff, tone: 'text-content-muted border-line' },
  } as const;
  const { label, icon: Icon, tone } = map[state];
  return (
    <span className={cn('vb-chip', tone)} title={`${t('layout.liveSocket')}: ${label}`}>
      <Icon className={cn('h-3 w-3', state === 'connecting' && 'animate-pulse-glow')} aria-hidden />
      {label}
    </span>
  );
}

export function Sidebar({ tab, onTab }: { tab: TabId; onTab(id: TabId): void }): JSX.Element {
  const { can, connection, t } = useApp();
  const items = NAV.filter((n) => !n.permission || can(n.permission) || can('admin'));
  return (
    <aside className="hidden w-60 shrink-0 flex-col gap-4 border-r border-line bg-bg-elevated/60 p-4 backdrop-blur-glass lg:flex">
      <Brand />
      <nav className="flex flex-1 flex-col gap-1" aria-label={t('layout.sections')}>
        {items.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onTab(item.id)}
              className={cn(
                'group relative flex items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition',
                active ? 'text-content' : 'text-content-muted hover:text-content',
              )}
              aria-current={active ? 'page' : undefined}
            >
              {active && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-xl border border-line-strong bg-bg-muted/80 shadow-glow" />}
              <Icon className={cn('relative h-4 w-4', active && 'text-accent')} aria-hidden />
              <span className="relative min-w-0">
                <span className="block truncate font-medium">{t(item.labelKey)}</span>
                <span className="block truncate text-[11px] text-content-muted">{t(item.hintKey)}</span>
              </span>
            </button>
          );
        })}
      </nav>
      <div className="flex items-center justify-between">
        <ConnectionBadge state={connection} />
        <span className="text-[10px] text-content-muted">v0.1.0</span>
      </div>
    </aside>
  );
}

export function Brand(): JSX.Element {
  const { t } = useApp();
  return (
    <div className="flex items-center gap-2.5 px-1 py-1">
      <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent/15 text-accent shadow-glow" aria-hidden>
        <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" width="18" height="18" fill="none" aria-hidden>
          <path d="M12 2 3 7v10l9 5 9-5V7l-9-5Z" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3 7l9 5 9-5M12 12v10" stroke="currentColor" strokeWidth="1.2" opacity="0.7" />
        </svg>
      </span>
      <div className="leading-tight">
        <p className="text-sm font-semibold tracking-tight">{t('app.brand.name')}</p>
        <p className="text-[10px] text-content-muted">{t('app.brand.tagline')}</p>
      </div>
    </div>
  );
}

export function TopBar({ onOpenPalette, onOpenNav }: { onOpenPalette(): void; onOpenNav(): void }): JSX.Element {
  const { servers, serverId, setServerId, mode, setMode, connection, api, toast, can, t } = useApp();
  const [stopping, setStopping] = useState(false);

  async function stopAll(): Promise<void> {
    if (!serverId) return;
    setStopping(true);
    try {
      await api.stopAll(serverId);
      toast('warning', t('toast.stopAllSent'), t('toast.stopAllSent.body'));
    } catch (err) {
      toast('error', t('toast.stopAllFailed'), err instanceof Error ? err.message : String(err));
    } finally {
      setStopping(false);
    }
  }

  return (
    <header className="flex items-center gap-3 border-b border-line bg-bg-elevated/50 px-4 py-2.5 backdrop-blur-glass">
      <Button variant="subtle" size="sm" className="lg:hidden" onClick={onOpenNav} aria-label={t('layout.openNavigation')}>
        <Command className="h-4 w-4" aria-hidden />
      </Button>
      <div className="flex min-w-0 items-center gap-2">
        <ServerIcon className="h-4 w-4 shrink-0 text-content-muted" aria-hidden />
        <Select
          aria-label={t('layout.server')}
          className="max-w-[240px] py-1 text-xs"
          value={serverId ?? ''}
          onChange={(e) => setServerId(e.target.value)}
        >
          {servers.length === 0 && <option value="">{t('layout.noServers')}</option>}
          {servers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name || s.id}
            </option>
          ))}
        </Select>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <ConnectionBadge state={connection} />
        <Button variant="ghost" size="sm" onClick={onOpenPalette} aria-label={t('layout.commandPalette')}>
          <Command className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden sm:inline">{t('layout.command')}</span>
          <kbd className="hidden rounded border border-line px-1 text-[10px] text-content-muted sm:inline">Ctrl K</kbd>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')} aria-label={t('layout.toggleTheme')}>
          {mode === 'dark' ? <Sun className="h-3.5 w-3.5" aria-hidden /> : <Moon className="h-3.5 w-3.5" aria-hidden />}
        </Button>
        {can('admin') && (
          <Button variant="danger" size="sm" loading={stopping} onClick={stopAll} title={t('layout.stopAll.title')}>
            <OctagonX className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">{t('layout.stopAll')}</span>
          </Button>
        )}
      </div>
    </header>
  );
}
