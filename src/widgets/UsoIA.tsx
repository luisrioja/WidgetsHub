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

interface Account {
  id: number;
  service_key: string;
  service_name: string;
  alias: string;
  primary_bar_key: string | null;
  bars: Bar[];
}

const STORAGE_KEY = 'widgethub-aiusage';
const REFRESH_MS = 2 * 60_000;

interface Settings {
  accountId: number | null;
}

const accountLabel = (a: Account) =>
  a.alias && a.alias !== a.service_name ? `${a.service_name} · ${a.alias}` : a.service_name;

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

  return (
    <WidgetPanel
      title="AI Usage"
      onHide={() => hideWidget('UsoIA')}
      href={appLink(source)}
      signal={toneFor(primary?.pct ?? null) === 'accent'}
      status={loading && !data ? 'SYNC' : undefined}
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

function AccountBars({ account, primaryKey }: { account: Account; primaryKey: string | null }) {
  const now = useNow(30_000);
  // Bars the agent has never read are noise in a widget; the app still lists them.
  const read = account.bars.filter((b) => b.used !== null);
  if (read.length === 0) {
    return <p className="nd-caption text-ink-disabled">No readings yet for this account.</p>;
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
      {bars.map((bar, i) => {
        const tone = toneFor(bar.pct);
        const reset = parseServerDate(bar.resets_at);
        return (
          <div key={bar.bar_key}>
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
              {reset !== null ? `${bar.used !== null && bar.limit !== null ? ' · ' : ''}resets ${formatIn(reset, now)}` : ''}
            </p>
          </div>
        );
      })}

      <p className="nd-caption mt-auto border-t border-line pt-3 text-ink-disabled">
        {fetched ? `Read ${formatAgo(fetched, now)}` : 'Never read'}
      </p>
    </div>
  );
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(n);
}
