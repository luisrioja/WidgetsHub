import { useCallback, useState } from 'react';
import WidgetPanel from '../components/WidgetPanel';
import { SegmentedBar } from '../components/ui';
import SourceGate, { Picker, SourceSettings } from '../components/sources/SourceGate';
import { useWidgetStore } from '../lib/widgetStore';
import { readState, writeState } from '../lib/syncStorage';
import { appLink, useSources } from '../lib/sources';
import { useSourceData } from '../lib/useSourceData';
import { useNow } from '../lib/useNow';
import { formatAgo, formatIn, parseServerDate } from '../lib/time';

export const title = 'AI Usage';
export const defaultSize = { cols: 1, rows: 1 };

/* ============================================================
   Model — the shape of AIUsages' GET /api/widget/quotas
   ============================================================ */

interface Bar {
  bar_key: string;
  label: string;
  unit: string | null;
  used: number | null;
  limit: number | null;
  pct: number | null;
  resets_at: string | null;
  fetched_at: string | null;
}

/**
 * Whether the figures can be trusted. AIUsages keeps the last good reading on
 * screen when it can no longer read: without this, a provider session that
 * expired months ago still shows its last percentage as if it were today.
 * Optional so an older AIUsages without it still renders.
 */
interface Health {
  /** The provider login died; only logging in again in AIUsages brings new figures. */
  needs_login: boolean;
  /** Why there is no fresh reading, if any. */
  error: string | null;
  /** Last good reading, SQLite UTC. */
  last_ok_at: string | null;
}

interface Account {
  id: number;
  service_key: string;
  service_name: string;
  alias: string;
  primary_bar_key: string | null;
  bars: Bar[];
  health?: Health;
}

const STORAGE_KEY = 'widgethub-aiusage';
const REFRESH_MS = 2 * 60_000;

interface Settings {
  accountId: number | null;
}

const isStale = (a: Account | null) => !!a?.health && (a.health.needs_login || !!a.health.error);

const accountLabel = (a: Account) =>
  (a.alias && a.alias !== a.service_name ? `${a.service_name} · ${a.alias}` : a.service_name) +
  (isStale(a) ? ' [stale]' : '');

/** Status colour goes on the value, never the label. */
function toneFor(pct: number | null): 'neutral' | 'warning' | 'accent' {
  if (pct === null) return 'neutral';
  if (pct >= 90) return 'accent';
  if (pct >= 75) return 'warning';
  return 'neutral';
}

const TONE_TEXT = { neutral: 'text-ink-display', warning: 'text-warning', accent: 'text-accent' };

/* ============================================================
   Component
   ============================================================ */

export default function UsoIA() {
  const hideWidget = useWidgetStore((s) => s.hideWidget);
  const source = useSources((s) => s.sources.aiusages);
  const [settings, setSettings] = useState<Settings>(() => ({
    accountId: null,
    ...readState<Partial<Settings>>(STORAGE_KEY, {}),
  }));
  const { data, error, loading } = useSourceData<{ accounts: Account[] }>(
    'aiusages',
    'quotas',
    undefined,
    REFRESH_MS,
  );

  const pick = useCallback((accountId: number) => {
    const next = { accountId };
    setSettings(next);
    writeState(STORAGE_KEY, next);
  }, []);

  const accounts = data?.accounts ?? [];
  const account = accounts.find((a) => a.id === settings.accountId) ?? accounts[0] ?? null;
  const readBars = account?.bars.filter((b) => b.used !== null) ?? [];
  const primary = readBars.find((b) => b.bar_key === account?.primary_bar_key) ?? readBars[0] ?? null;
  const stale = isStale(account);

  return (
    <WidgetPanel
      title="AI Usage"
      onHide={() => hideWidget('UsoIA')}
      href={appLink(source)}
      // An old 95 % is not an alarm about today: no signal while the figures are stale.
      signal={!stale && toneFor(primary?.pct ?? null) === 'accent'}
      status={loading && !data ? 'SYNC' : stale ? 'STALE' : undefined}
      settingsContent={<SourceSettings source="aiusages" />}
    >
      <SourceGate source="aiusages">
        <div className="flex flex-1 flex-col gap-5">
          {accounts.length > 0 && (
            <Picker
              label="Provider"
              value={account?.id ?? null}
              options={accounts.map((a) => ({ value: a.id, label: accountLabel(a) }))}
              onChange={pick}
            />
          )}

          {error && <p className="nd-caption text-accent">[{error}]</p>}

          {data && accounts.length === 0 && (
            <p className="nd-caption text-ink-disabled">No accounts linked in AIUsages yet.</p>
          )}

          {account && <AccountBars account={account} primaryKey={primary?.bar_key ?? null} />}
        </div>
      </SourceGate>
    </WidgetPanel>
  );
}

function StaleNotice({ health, now }: { health: Health; now: number }) {
  const lastOk = parseServerDate(health.last_ok_at);
  return (
    <div className="flex flex-col gap-1">
      <p className="nd-caption text-warning">
        {health.needs_login
          ? 'Frozen: the provider session expired. Log in again in AIUsages → Services.'
          : 'The last read failed: these figures are old.'}
      </p>
      <p className="nd-caption text-ink-disabled">
        {lastOk !== null ? `Last good reading ${formatAgo(lastOk, now)}` : 'No good reading yet'}
        {health.error ? ` · ${health.error}` : ''}
      </p>
    </div>
  );
}

function AccountBars({ account, primaryKey }: { account: Account; primaryKey: string | null }) {
  const now = useNow(30_000);
  const stale = isStale(account);
  // Bars the agent has never read are noise in a widget; the app still lists them.
  const read = account.bars.filter((b) => b.used !== null);
  if (read.length === 0) {
    return stale && account.health ? (
      <StaleNotice health={account.health} now={now} />
    ) : (
      <p className="nd-caption text-ink-disabled">No readings yet for this account.</p>
    );
  }

  // The primary bar first, as the hero reading; the rest below it.
  const bars = [...read].sort(
    (a, b) => Number(b.bar_key === primaryKey) - Number(a.bar_key === primaryKey),
  );
  const fetched = bars
    .map((b) => parseServerDate(b.fetched_at))
    .filter((d): d is number => d !== null)
    .sort((a, b) => b - a)[0];

  return (
    <div className="flex flex-1 flex-col gap-5">
      {stale && account.health && <StaleNotice health={account.health} now={now} />}
      {bars.map((bar, i) => {
        const reset = parseServerDate(bar.resets_at);
        // The window already reset since this reading: its percentage no longer holds.
        const expired = reset !== null && reset <= now;
        const old = stale || expired;
        const tone = old ? 'neutral' : toneFor(bar.pct);
        return (
          <div key={bar.bar_key} className={old ? 'opacity-40' : undefined}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="nd-label truncate">{bar.label}</span>
              <span
                className={`nd-data shrink-0 ${i === 0 ? 'text-heading' : 'text-body-sm'} ${TONE_TEXT[tone]}`}
              >
                {bar.pct === null ? '—' : `${Math.round(bar.pct)}%`}
              </span>
            </div>
            <div className="mt-2">
              <SegmentedBar
                progress={(bar.pct ?? 0) / 100}
                segments={i === 0 ? 30 : 24}
                height={i === 0 ? 10 : 5}
                tone={tone}
                label={`${bar.label} used`}
              />
            </div>
            <p className="nd-caption mt-1.5 text-ink-disabled">
              {bar.used !== null && bar.limit !== null
                ? `${formatNumber(bar.used)} / ${formatNumber(bar.limit)}${bar.unit ? ` ${bar.unit}` : ''}`
                : ''}
              {reset !== null
                ? `${bar.used !== null && bar.limit !== null ? ' · ' : ''}${
                    expired ? `reset ${formatAgo(reset, now)}` : `resets ${formatIn(reset, now)}`
                  }`
                : ''}
            </p>
          </div>
        );
      })}

      {/* When stale, the notice above already says when the last good reading was. */}
      {!stale && (
        <p className="nd-caption mt-auto border-t border-line pt-3 text-ink-disabled">
          {fetched ? `Read ${formatAgo(fetched, now)}` : 'Never read'}
        </p>
      )}
    </div>
  );
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(n);
}
