import { Boxes, Hammer, History, LayoutDashboard, Library, ScrollText, Settings } from 'lucide-react';
import type { ComponentType } from 'react';

export type TabId = 'build' | 'jobs' | 'history' | 'library' | 'edit' | 'settings' | 'logs';

export interface NavItem {
  id: TabId;
  label: string;
  hint: string;
  icon: ComponentType<{ className?: string }>;
  /** Builder permission required to see the tab (view is always implied). */
  permission?: 'build' | 'edit' | 'admin';
}

export const NAV: NavItem[] = [
  { id: 'build', label: 'Build', hint: 'Prompt, watch the pipeline, preview in 3D', icon: Hammer, permission: 'build' },
  { id: 'jobs', label: 'Jobs', hint: 'Queue, progress, approve, cancel', icon: LayoutDashboard },
  { id: 'history', label: 'History', hint: 'Timeline, diff, undo/redo', icon: History },
  { id: 'library', label: 'Library', hint: 'Saved builds, styles, export', icon: Library },
  { id: 'edit', label: 'Edit', hint: 'Targeted edits with a highlighted diff', icon: Boxes, permission: 'edit' },
  { id: 'settings', label: 'Settings', hint: 'Models, limits, quotas, usage', icon: Settings },
  { id: 'logs', label: 'Logs', hint: 'Live event stream', icon: ScrollText },
];
