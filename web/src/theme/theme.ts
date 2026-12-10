/**
 * Theme preferences. Mode + accent are mirrored onto <html data-vb-mode data-vb-accent> so the
 * Tailwind tokens (src/theme/victus.css) react without a rebuild. When embedded in a panel tab, the
 * container may pre-set these attributes; we respect and persist the user's choice locally.
 */

export interface ThemePreferences {
  mode: 'dark' | 'light';
  accent: AccentName;
  customAccent: string;
}

export type AccentName =
  | 'violet'
  | 'cyan'
  | 'emerald'
  | 'rose'
  | 'amber'
  | 'blue'
  | 'teal'
  | 'indigo'
  | 'fuchsia'
  | 'orange'
  | 'sky'
  | 'lime'
  | 'red'
  | 'slate'
  | 'mono'
  | 'custom';

export const ACCENTS: { name: Exclude<AccentName, 'custom'>; hex: string }[] = [
  { name: 'violet', hex: '#a855f7' },
  { name: 'cyan', hex: '#06b6d4' },
  { name: 'emerald', hex: '#22c55e' },
  { name: 'rose', hex: '#f43f5e' },
  { name: 'amber', hex: '#f59e0b' },
  { name: 'blue', hex: '#3b82f6' },
  { name: 'teal', hex: '#14b8a6' },
  { name: 'indigo', hex: '#6366f1' },
  { name: 'fuchsia', hex: '#d946ef' },
  { name: 'orange', hex: '#f97316' },
  { name: 'sky', hex: '#0ea5e9' },
  { name: 'lime', hex: '#84cc16' },
  { name: 'red', hex: '#ef4444' },
  { name: 'slate', hex: '#64748b' },
  { name: 'mono', hex: '#d4d4d8' },
];

const STORAGE_KEY = 'victus-builder-theme';

export function loadThemePreferences(): ThemePreferences {
  const fallback: ThemePreferences = { mode: 'dark', accent: 'violet', customAccent: '#a855f7' };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ThemePreferences>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

export function applyThemePreferences(prefs: ThemePreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.vbMode = prefs.mode;
  root.dataset.vbAccent = prefs.accent;
  if (prefs.accent === 'custom') {
    const rgb = hexToRgbTriplet(prefs.customAccent);
    root.style.setProperty('--vb-accent', rgb);
    root.style.setProperty('--vb-accent-soft', `rgba(${rgb.split(' ').join(', ')}, 0.18)`);
  } else {
    root.style.removeProperty('--vb-accent');
    root.style.removeProperty('--vb-accent-soft');
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore quota / private mode */
  }
}

export function hexToRgbTriplet(hex: string): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = Number.parseInt(full || 'a855f7', 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `${r} ${g} ${b}`;
}
