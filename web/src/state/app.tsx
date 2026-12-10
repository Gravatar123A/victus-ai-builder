import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { GatewayClient, resolveRuntime, type Api, type RuntimeConfig } from '../api/client';
import { MockApi } from '../api/mock';
import { PanelSocket, type ConnectionState } from '../api/ws';
import type { PanelWsMessage, Server } from '../api/types';
import { applyThemePreferences, loadThemePreferences, type ThemePreferences } from '../theme/theme';
import { makeT, resolveLocale, type LocaleId, type TranslateFn } from '../i18n';

export interface Toast {
  id: string;
  kind: 'info' | 'success' | 'error' | 'warning';
  title: string;
  body?: string;
}

interface AppContextValue {
  rt: RuntimeConfig;
  api: Api;
  mode: ThemePreferences['mode'];
  accent: ThemePreferences['accent'];
  customAccent: string;
  setMode(mode: ThemePreferences['mode']): void;
  setAccent(accent: ThemePreferences['accent'], custom?: string): void;

  servers: Server[];
  serversLoading: boolean;
  serverId: string | null;
  setServerId(id: string): void;
  reloadServers(): Promise<void>;

  can(permission: 'view' | 'build' | 'edit' | 'undo' | 'admin'): boolean;

  /** Active UI locale and its translator (i18n scaffolding — `en` ships today). */
  locale: LocaleId;
  setLocale(locale: LocaleId): void;
  t: TranslateFn;

  connection: ConnectionState;
  /** Subscribe to live panel messages for the active server. Returns an unsubscribe fn. */
  onMessage(handler: (msg: PanelWsMessage) => void): () => void;

  toasts: Toast[];
  toast(kind: Toast['kind'], title: string, body?: string): void;
  dismissToast(id: string): void;
}

const AppContext = createContext<AppContextValue | null>(null);

const LOCALE_KEY = 'victus-builder-locale';

function loadLocale(): LocaleId {
  if (typeof localStorage === 'undefined') {
    return resolveLocale();
  }
  try {
    return resolveLocale(localStorage.getItem(LOCALE_KEY), typeof navigator !== 'undefined' ? navigator.language : null);
  } catch {
    return resolveLocale();
  }
}

export function AppProvider({ children }: { children: ReactNode }): JSX.Element {
  const rt = useMemo(() => resolveRuntime(), []);
  const api = useMemo<Api>(() => (rt.mock ? new MockApi() : new GatewayClient(rt)), [rt]);
  const mockRef = useRef(api instanceof MockApi ? (api as MockApi) : null);

  const [theme, setTheme] = useState<ThemePreferences>(() => loadThemePreferences());
  useEffect(() => applyThemePreferences(theme), [theme]);

  const [locale, setLocaleState] = useState<LocaleId>(() => loadLocale());
  const t = useMemo(() => makeT(locale), [locale]);
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
    try {
      localStorage.setItem(LOCALE_KEY, locale);
    } catch {
      /* ignore quota / private mode */
    }
  }, [locale]);
  const setLocale = useCallback((next: LocaleId) => setLocaleState(next), []);

  const [servers, setServers] = useState<Server[]>([]);
  const [serversLoading, setServersLoading] = useState(true);
  const [serverId, setServerIdState] = useState<string | null>(rt.serverId);

  const [toasts, setToasts] = useState<Toast[]>([]);
  const [connection, setConnection] = useState<ConnectionState>('closed');

  const listeners = useRef(new Set<(msg: PanelWsMessage) => void>());
  const socketRef = useRef<PanelSocket | null>(null);

  const onMessage = useCallback((handler: (msg: PanelWsMessage) => void) => {
    listeners.current.add(handler);
    return () => listeners.current.delete(handler);
  }, []);

  // --- live socket (real or mock) -------------------------------------------
  useEffect(() => {
    if (!serverId) return;
    const handlers = {
      onMessage: (msg: PanelWsMessage) => listeners.current.forEach((h) => h(msg)),
      onState: setConnection,
    };
    let dispose: () => void;
    if (rt.mock && mockRef.current) {
      const socket = mockRef.current.socket(handlers);
      socket.connect();
      socket.subscribe(serverId);
      dispose = () => socket.close();
    } else {
      const socket = new PanelSocket(rt.gatewayUrl, rt.token, handlers);
      socket.connect();
      socket.subscribe(serverId);
      socketRef.current = socket;
      dispose = () => socket.close();
    }
    return dispose;
  }, [serverId, rt.mock, rt.gatewayUrl, rt.token]);

  // --- servers --------------------------------------------------------------
  const reloadServers = useCallback(async () => {
    setServersLoading(true);
    try {
      const list = await api.listServers();
      setServers(list);
      setServerIdState((current) => current ?? list[0]?.id ?? null);
    } catch (err) {
      toast('error', 'Could not load servers', errText(err));
    } finally {
      setServersLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  useEffect(() => {
    void reloadServers();
  }, [reloadServers]);

  const setServerId = useCallback((id: string) => setServerIdState(id), []);

  const can = useCallback(
    (permission: 'view' | 'build' | 'edit' | 'undo' | 'admin') => {
      if (rt.isRootAdmin) return true;
      return rt.permissions.includes('admin') || rt.permissions.includes(permission);
    },
    [rt],
  );

  const toast = useCallback((kind: Toast['kind'], title: string, body?: string) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, kind, title, body }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const value: AppContextValue = {
    rt,
    api,
    mode: theme.mode,
    accent: theme.accent,
    customAccent: theme.customAccent,
    setMode: (mode) => setTheme((t) => ({ ...t, mode })),
    setAccent: (accent, custom) => setTheme((t) => ({ ...t, accent, customAccent: custom ?? t.customAccent })),
    servers,
    serversLoading,
    serverId,
    setServerId,
    reloadServers,
    can,
    locale,
    setLocale,
    t,
    connection,
    onMessage,
    toasts,
    toast,
    dismissToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}

export function errText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
