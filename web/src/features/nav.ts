import { Boxes, Hammer, History, LayoutDashboard, Library, ScrollText, Settings } from 'lucide-react';
import type { ComponentType } from 'react';
import type { TranslationKey } from '../i18n';

export type TabId = 'build' | 'jobs' | 'history' | 'library' | 'edit' | 'settings' | 'logs';

export interface NavItem {
  id: TabId;
  /** i18n keys resolved with `t()` at render time (see src/i18n). */
  labelKey: TranslationKey;
  hintKey: TranslationKey;
  icon: ComponentType<{ className?: string }>;
  /** Builder permission required to see the tab (view is always implied). */
  permission?: 'build' | 'edit' | 'admin';
}

export const NAV: NavItem[] = [
  { id: 'build', labelKey: 'nav.build.label', hintKey: 'nav.build.hint', icon: Hammer, permission: 'build' },
  { id: 'jobs', labelKey: 'nav.jobs.label', hintKey: 'nav.jobs.hint', icon: LayoutDashboard },
  { id: 'history', labelKey: 'nav.history.label', hintKey: 'nav.history.hint', icon: History },
  { id: 'library', labelKey: 'nav.library.label', hintKey: 'nav.library.hint', icon: Library },
  { id: 'edit', labelKey: 'nav.edit.label', hintKey: 'nav.edit.hint', icon: Boxes, permission: 'edit' },
  { id: 'settings', labelKey: 'nav.settings.label', hintKey: 'nav.settings.hint', icon: Settings },
  { id: 'logs', labelKey: 'nav.logs.label', hintKey: 'nav.logs.hint', icon: ScrollText },
];
