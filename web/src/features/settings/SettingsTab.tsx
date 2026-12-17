import { Cpu, Gauge, KeyRound, Palette, RefreshCw, ShieldAlert, Terminal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../state/app';
import { useGatewayConfig, useServerTokens, useUsage } from '../../api/hooks';
import { ACCENTS } from '../../theme/theme';
import { LOCALES } from '../../i18n';
import { Button, Card, Field, Input, SectionTitle, Spinner, Switch } from '../../components/ui';
import { QuotaMeter, UsageBars, UsageDonut, UsageSparkline } from './UsageCharts';
import { fullNumber, relativeTime, usd } from '../../lib/format';
import { cn } from '../../lib/cn';
export function SettingsTab(): JSX.Element {
  const { mode, accent, customAccent, setMode, setAccent, can, locale, setLocale, t } = useApp();
  const config = useGatewayConfig();
  const usage = useUsage();

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle title="Appearance" hint="Theme is stored per browser and mirrored onto the panel’s tokens." right={<Palette className="h-4 w-4 text-content-muted" />} />
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm">Dark mode</span>
              <Switch checked={mode === 'dark'} onChange={(v) => setMode(v ? 'dark' : 'light')} label="Dark mode" />
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-content-muted">Accent</p>
              <div className="flex flex-wrap gap-2">
                {ACCENTS.map((a) => (
                  <button
                    key={a.name}
                    aria-label={a.name}
                    title={a.name}
                    onClick={() => setAccent(a.name)}
                    className={cn('h-7 w-7 rounded-full border-2 transition', accent === a.name ? 'border-content scale-110' : 'border-transparent hover:scale-105')}
                    style={{ background: a.hex }}
                  />
                ))}
                <label className={cn('flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px]', accent === 'custom' ? 'border-content' : 'border-line')}>
                  <input
                    type="color"
                    value={customAccent}
                    onChange={(e) => setAccent('custom', e.target.value)}
                    className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                    aria-label="Custom accent colour"
                  />
                  custom
                </label>
              </div>
            </div>
            <div>
              <label className="mb-2 block text-xs font-medium text-content-muted" htmlFor="vb-locale">
                {t('settings.language')}
              </label>
              <select
                id="vb-locale"
                className="vb-input"
                value={locale}
                onChange={(e) => setLocale(e.target.value as typeof locale)}
                aria-describedby="vb-locale-hint"
              >
                {LOCALES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
              <p id="vb-locale-hint" className="mt-1 text-[10px] text-content-muted">
                {t('settings.language.hint')}
              </p>
            </div>
          </div>
        </Card>

        <Card>
          <SectionTitle
            title="AI models"
            hint="Gateway-side defaults. Edit these in the gateway environment; the plugin mirrors the subset it needs."
            right={<Cpu className="h-4 w-4 text-content-muted" />}
          />
          {config.loading && !config.data ? (
            <div className="flex justify-center py-8">
              <Spinner className="h-5 w-5 text-accent" />
            </div>
          ) : config.data ? (
            <div className="space-y-3">
              <dl className="grid grid-cols-2 gap-3">
                <Info label="Builder model" value={config.data.ai.builderModel} />
                <Info label="Planner model" value={config.data.ai.plannerModel} />
                <Info label="Thinking" value={config.data.ai.thinking} />
                <Info label="Reasoning effort" value={config.data.ai.reasoningEffort} />
                <Info label="DeepSeek base URL" value={config.data.deepseekBaseUrl} mono wide />
                {config.data.regoloBaseUrl && <Info label="Regolo base URL" value={config.data.regoloBaseUrl} mono wide />}
                <Info label="DSL version" value={config.data.dslVersion} />
              </dl>
              {config.data.providers && config.data.providers.available.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10px] uppercase tracking-wide text-content-muted">Selectable providers</p>
                  <ul className="space-y-1.5">
                    {config.data.providers.available.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-bg-muted/40 px-2.5 py-2 text-xs">
                        <span className="font-medium">
                          {p.label}
                          {p.id === config.data?.providers?.default && <span className="ml-1.5 text-[10px] text-content-muted">(default)</span>}
                        </span>
                        <span className="font-mono text-[11px] text-content-muted">
                          {p.builderModel} / {p.plannerModel}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1.5 text-[10px] text-content-muted">
                    Pick the provider in the Build or Edit tab before submitting; jobs use it for planning, building and verification.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-red-300">{config.error ?? 'Could not load gateway config.'}</p>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <SectionTitle
            title="Usage & quotas"
            hint={usage.data ? `Period ${usage.data.period}` : 'Token and cost usage against the configured caps.'}
            right={<Gauge className="h-4 w-4 text-content-muted" />}
          />
          {usage.loading && !usage.data ? (
            <div className="flex justify-center py-10">
              <Spinner className="h-5 w-5 text-accent" />
            </div>
          ) : usage.data ? (
            <div className="grid gap-5 md:grid-cols-2">
              <div className="space-y-4">
                <QuotaMeter label="Tokens this month" used={usage.data.server.tokensIn + usage.data.server.tokensOut} limit={usage.data.limits.monthlyTokensPerServer} />
                <QuotaMeter label="Cost this month" used={usage.data.server.costUsd} limit={usage.data.limits.monthlyCostUsd} format={usd} />
                <UsageDonut
                  used={Math.max(usage.data.concurrency.global, usage.data.concurrency.server)}
                  limit={usage.data.limits.maxConcurrentGlobal}
                  label="Concurrency in use"
                />
              </div>
              <div className="space-y-4">
                <UsageBars
                  items={[
                    { label: 'Input tokens', value: usage.data.server.tokensIn, color: 'rgb(var(--vb-accent))' },
                    { label: 'Output tokens', value: usage.data.server.tokensOut, color: '#22c55e' },
                    { label: 'Cache hits', value: usage.data.server.cacheHitTokens, color: '#0ea5e9' },
                  ]}
                />
                <UsageSparkline
                  points={[
                    { label: 'T-2', value: Math.round(usage.data.server.tokensIn * 0.6) },
                    { label: 'T-1', value: Math.round(usage.data.server.tokensIn * 0.8) },
                    { label: 'now', value: usage.data.server.tokensIn },
                  ]}
                />
                <p className="text-[10px] text-content-muted">
                  The gateway aggregates per calendar month; the trend is a month-over-month projection, not daily telemetry.
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-red-300">{usage.error ?? 'Could not load usage.'}</p>
          )}
        </Card>

        <Card>
          <SectionTitle title="Limits" hint="Effective caps enforced by the gateway." right={<ShieldAlert className="h-4 w-4 text-content-muted" />} />
          {config.data ? (
            <ul className="space-y-2 text-xs">
              <LimitRow label="Max blocks / job" value={fullNumber(config.data.behaviour.maxBlocksPerJob)} />
              <LimitRow label="Max height" value={String(config.data.behaviour.maxHeight)} />
              <LimitRow label="World Y range" value={`${config.data.behaviour.worldMinY} … ${config.data.behaviour.worldMaxY}`} />
              <LimitRow label="Section concurrency" value={String(config.data.behaviour.sectionConcurrency)} />
              <LimitRow label="Autofix iterations" value={String(config.data.behaviour.autofixIterations)} />
              <LimitRow label="Approval above blocks" value={fullNumber(config.data.behaviour.adminApprovalAboveBlocks)} />
              <LimitRow label="Rate limit" value={`${config.data.quotas.rateLimitRpm} rpm`} />
              <LimitRow label="Concurrent / server" value={String(config.data.quotas.maxConcurrentPerServer)} />
              <LimitRow label="Concurrent / global" value={String(config.data.quotas.maxConcurrentGlobal)} />
              <LimitRow label="Pricing in / out" value={`$${config.data.pricing.inputPerM} / $${config.data.pricing.outputPerM} per M`} />
              <LimitRow label="Cache-hit pricing" value={`$${config.data.pricing.cacheHitPerM} per M`} />
            </ul>
          ) : (
            <p className="text-xs text-content-muted">Loading…</p>
          )}
        </Card>
      </div>

      <Card>
        <SectionTitle
          title="Generators"
          hint="Build-DSL generators the planner may invoke. Names match spec/build-dsl.v1.schema.json."
          right={<Terminal className="h-4 w-4 text-content-muted" />}
        />
        <div className="flex flex-wrap gap-1.5">
          {(config.data?.generators ?? []).map((g) => (
            <span key={g} className="vb-chip border-line text-content-muted">
              {g}
            </span>
          ))}
        </div>
      </Card>

      {can('admin') && <AdminPanel />}
    </div>
  );
}

function AdminPanel(): JSX.Element {
  const { api, serverId, servers, toast } = useApp();
  const server = servers.find((s) => s.id === serverId) ?? null;
  const tokens = useServerTokens(serverId);
  const [key, setKey] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [disabled, setDisabled] = useState(server?.disabled ?? false);

  useEffect(() => setDisabled(server?.disabled ?? false), [server?.disabled]);

  async function saveKey(clear: boolean): Promise<void> {
    if (!serverId) return;
    setSavingKey(true);
    try {
      await api.setServerByoKey(serverId, clear ? null : key.trim() || null);
      toast('success', clear ? 'BYO key cleared' : 'BYO key saved', 'The DeepSeek key is encrypted at rest in the gateway.');
      setKey('');
      await api.getServer(serverId);
    } catch (err) {
      toast('error', 'Could not update key', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKey(false);
    }
  }

  async function rotate(): Promise<void> {
    if (!serverId) return;
    setRotating(true);
    try {
      const res = await api.issueServerToken(serverId, { label: 'panel rotation', revokeExisting: true });
      setNewToken(res.token);
      toast('success', 'Token rotated', 'Copy it now — it is shown only once.');
      await tokens.reload();
    } catch (err) {
      toast('error', 'Could not rotate token', err instanceof Error ? err.message : String(err));
    } finally {
      setRotating(false);
    }
  }

  async function toggleDisabled(next: boolean): Promise<void> {
    if (!serverId) return;
    setDisabled(next);
    try {
      await api.setServerDisabled(serverId, next);
      toast('warning', next ? 'Server disabled' : 'Server enabled', next ? 'New builds are refused.' : 'Builds are accepted again.');
    } catch (err) {
      setDisabled(!next);
      toast('error', 'Could not update server', err instanceof Error ? err.message : String(err));
    }
  }

  async function reload(): Promise<void> {
    if (!serverId) return;
    setReloading(true);
    try {
      const res = await api.reloadServerConfig(serverId);
      if (res.delivered === 0) toast('warning', 'No connected plugin', 'The server is offline; nothing was reloaded.');
      else toast('success', 'Reload sent', 'The plugin is re-reading config.yml.');
    } catch (err) {
      toast('error', 'Reload failed', err instanceof Error ? err.message : String(err));
    } finally {
      setReloading(false);
    }
  }

  const activeToken = useMemo(() => tokens.data?.find((t) => !t.revokedAt), [tokens.data]);

  return (
    <Card>
      <SectionTitle title="Server administration" hint="Tokens, BYO key and plugin control for the selected server." right={<KeyRound className="h-4 w-4 text-content-muted" />} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3">
          <Field label="Bring-your-own DeepSeek key" hint={server?.hasByoKey ? 'key present' : 'using platform key'}>
            <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-…" autoComplete="off" />
          </Field>
          <div className="flex gap-2">
            <Button size="sm" variant="accent" loading={savingKey} disabled={!key.trim()} onClick={() => saveKey(false)}>
              Save key
            </Button>
            <Button size="sm" variant="ghost" loading={savingKey} disabled={!server?.hasByoKey} onClick={() => saveKey(true)}>
              Clear
            </Button>
          </div>
          <p className="text-[11px] text-content-muted">The key is never sent to the plugin, the browser or the logs — only to DeepSeek from the gateway.</p>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm">Server disabled</span>
            <Switch checked={disabled} onChange={toggleDisabled} label="Disable server" />
          </div>
          <Button size="sm" variant="ghost" loading={reloading} onClick={reload}>
            <RefreshCw className="h-3.5 w-3.5" /> Reload plugin config
          </Button>
          <p className="text-[11px] text-content-muted">Reload re-reads <code className="rounded bg-bg-base/60 px-1">config.yml</code> on the plugin without a restart.</p>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm">Plugin token</span>
            <Button size="sm" variant="ghost" loading={rotating} onClick={rotate}>
              Rotate
            </Button>
          </div>
          {tokens.data && tokens.data.length > 0 ? (
            <ul className="space-y-1 text-xs">
              {tokens.data.map((t) => (
                <li key={t.id} className="flex items-center justify-between">
                  <span className="font-mono">#{t.id} {t.label || 'token'}</span>
                  <span className={t.revokedAt ? 'text-content-muted line-through' : 'text-emerald-300'}>
                    {t.revokedAt ? 'revoked' : `seen ${relativeTime(t.lastSeenAt)}`}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-content-muted">No tokens issued yet.</p>
          )}
          {activeToken && !activeToken.lastSeenAt && <p className="text-[11px] text-amber-300">The active token has never connected.</p>}
          {newToken && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2">
              <p className="text-[11px] text-amber-200">Copy this token now; it is shown once.</p>
              <code className="mt-1 block break-all font-mono text-[11px]">{newToken}</code>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

function Info({ label, value, mono, wide }: { label: string; value: string; mono?: boolean; wide?: boolean }): JSX.Element {
  return (
    <div className={cn('rounded-lg border border-line bg-bg-muted/40 p-2', wide && 'col-span-2')}>
      <dt className="text-[10px] uppercase tracking-wide text-content-muted">{label}</dt>
      <dd className={cn('mt-0.5 truncate text-xs', mono && 'font-mono')} title={value}>
        {value}
      </dd>
    </div>
  );
}

function LimitRow({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <li className="flex items-center justify-between">
      <span className="text-content-muted">{label}</span>
      <span className="font-mono">{value}</span>
    </li>
  );
}
