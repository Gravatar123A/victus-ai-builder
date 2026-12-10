/**
 * English dictionary. Keys are dotted and stable; add a new locale by copying this object into a
 * sibling file (e.g. `de.ts`) and registering it in `index.ts`. Values may contain `{placeholders}`.
 */
export const en = {
  // navigation
  'nav.build.label': 'Build',
  'nav.build.hint': 'Prompt, watch the pipeline, preview in 3D',
  'nav.jobs.label': 'Jobs',
  'nav.jobs.hint': 'Queue, progress, approve, cancel',
  'nav.history.label': 'History',
  'nav.history.hint': 'Timeline, diff, undo/redo',
  'nav.library.label': 'Library',
  'nav.library.hint': 'Saved builds, styles, export',
  'nav.edit.label': 'Edit',
  'nav.edit.hint': 'Targeted edits with a highlighted diff',
  'nav.settings.label': 'Settings',
  'nav.settings.hint': 'Models, limits, approvals, usage',
  'nav.logs.label': 'Logs',
  'nav.logs.hint': 'Live gateway + plugin log stream',

  // shell
  'app.skipToContent': 'Skip to main content',
  'app.brand.name': 'Victus Builder',
  'app.brand.tagline': 'AI build studio',
  'app.noServer.title': 'No server selected',
  'app.noServer.offline': 'The gateway is unreachable. Check the gateway URL and your panel token.',
  'app.noServer.empty': 'This account has no builder-enabled servers yet.',
  'layout.sections': 'Sections',
  'layout.openNavigation': 'Open navigation',
  'layout.closeNavigation': 'Close navigation',
  'layout.server': 'Server',
  'layout.noServers': 'No servers',
  'layout.commandPalette': 'Command palette',
  'layout.command': 'Command',
  'layout.toggleTheme': 'Toggle light and dark theme',
  'layout.stopAll': 'Stop all',
  'layout.stopAll.title': 'Stop all jobs on this server',
  'layout.liveSocket': 'Live socket',
  'layout.status.live': 'live',
  'layout.status.connecting': 'connecting',
  'layout.status.offline': 'offline',

  // palette
  'palette.dialog': 'Command palette',
  'palette.search': 'Search commands',
  'palette.placeholder': 'Jump to a section or run a command…',
  'palette.noMatches': 'No matches.',
  'palette.group.navigate': 'Navigate',
  'palette.group.appearance': 'Appearance',
  'palette.group.danger': 'Danger',
  'palette.themeSwitch': 'Switch to {mode} theme',
  'palette.cycleAccent': 'Cycle accent colour',
  'palette.stopAll': 'Stop all jobs on this server',

  // toasts
  'toast.dismiss': 'Dismiss',
  'toast.serversError': 'Could not load servers',
  'toast.stopAllSent': 'Stop-all sent',
  'toast.stopAllSent.body': 'The plugin will cancel its queue and running job.',
  'toast.stopAllFailed': 'Stop-all failed',

  // settings
  'settings.language': 'Language',
  'settings.language.hint': 'Interface language (more locales coming).',
} as const;

export type TranslationKey = keyof typeof en;
