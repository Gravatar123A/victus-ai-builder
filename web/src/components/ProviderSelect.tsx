import { useCallback, useEffect, useState } from 'react';
import type { GatewayConfig, GatewayProvider } from '../api/types';
import { Field, Select } from './ui';

const NO_PROVIDERS: GatewayProvider[] = [];
const STORAGE_KEY = 'victus_builder_provider';

/** Persisted provider choice shared by the Build and Edit tabs. */
export function useProvider(defaultId = 'openrouter'): [string, (id: string) => void] {
  const [provider, setProvider] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || defaultId;
    } catch {
      return defaultId;
    }
  });
  const update = useCallback((id: string) => {
    setProvider(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // Storage can be unavailable in sandboxed frames.
    }
  }, []);
  return [provider, update];
}

export function ProviderSelect({
  config,
  value,
  onChange,
}: {
  config: GatewayConfig | null;
  value: string;
  onChange: (id: string) => void;
}): JSX.Element | null {
  const providers = config?.providers?.available ?? NO_PROVIDERS;
  const fallback = config?.providers?.default ?? 'openrouter';

  useEffect(() => {
    if (providers.length > 0 && !providers.some((p) => p.id === value)) {
      onChange(fallback);
    }
  }, [providers, value, fallback, onChange]);

  if (providers.length <= 1) return null;

  return (
    <Field label="AI provider" hint="Use the other one if this provider is down">
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {providers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label} — {p.builderModel}
          </option>
        ))}
      </Select>
    </Field>
  );
}
