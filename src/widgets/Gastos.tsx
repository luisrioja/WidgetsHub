import { useCallback, useState } from 'react';
import WidgetPanel from '../components/WidgetPanel';
import { Icon } from '../components/ui';
import SourceGate, { Picker, SourceSettings } from '../components/sources/SourceGate';
import { useWidgetStore } from '../lib/widgetStore';
import { useThemeStore } from '../lib/themeStore';
import { readState, writeState } from '../lib/syncStorage';
import { appLink, useSources } from '../lib/sources';
import { useSourceData } from '../lib/useSourceData';

export const title = 'Expenses';
export const defaultSize = { cols: 1, rows: 1 };

/* ============================================================
   Model — Gastos' (MoneyTracker) GET /api/widget/accounts[/:id/summary]
   ============================================================ */

interface AccountItem {
  id: number;
  name: string;
  currency: string;
  monthTotalCents: number;
}

interface Category {
  id: number;
  name: string;
  color: string;
  total: number;
  count: number;
}

interface Summary {
  account: { id: number; name: string; currency: string };
  month: string;
  totalCents: number;
  budgetCents: number | null;
  byCategory: Category[];
}

const STORAGE_KEY = 'widgethub-expenses';
const REFRESH_MS = 2 * 60_000;

/**
 * The category colours are Gastos' own palette (its DESIGN.md), so a section
 * reads the same here as in the app. They are data, not decoration: the one
 * place this panel lets colour through. A custom hex is used as is.
 */
const PALETTE: Record<string, { dark: string; light: string }> = {
  lime: { dark: '#a7cf5a', light: '#8db544' },
  lilac: { dark: '#a78bfa', light: '#8b6cf0' },
  cream: { dark: '#d9c79a', light: '#bfa96f' },
  pink: { dark: '#e3a3a3', light: '#cf8080' },
  mint: { dark: '#7fc99a', light: '#5aae78' },
  coral: { dark: '#e0a382', light: '#d0845e' },
  navy: { dark: '#8b87d8', light: '#1f1d3d' },
};

function colorOf(color: string, dark: boolean): string {
  const named = PALETTE[color];
  if (named) return dark ? named.dark : named.light;
  return /^#[0-9a-f]{6}$/i.test(color) ? color : dark ? PALETTE.lime.dark : PALETTE.lime.light;
}

function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' })
    .format(new Date(y, m - 1, 1))
    .toUpperCase();
}

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: currency || 'EUR',
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

/* ============================================================
   Component
   ============================================================ */

export default function Gastos() {
  const hideWidget = useWidgetStore((s) => s.hideWidget);
  const source = useSources((s) => s.sources.moneytracker);
  const [accountId, setAccountId] = useState<number | null>(
    () => readState<{ accountId?: number | null }>(STORAGE_KEY, {}).accountId ?? null,
  );
  const [month, setMonth] = useState(currentMonth);

  const accounts = useSourceData<{ accounts: AccountItem[] }>('moneytracker', 'accounts');
  const list = accounts.data?.accounts ?? [];
  const account = list.find((a) => a.id === accountId) ?? list[0] ?? null;

  const summary = useSourceData<Summary>(
    'moneytracker',
    account ? `accounts/${account.id}/summary` : null,
    { month },
    REFRESH_MS,
  );

  const pick = useCallback((id: number) => {
    setAccountId(id);
    writeState(STORAGE_KEY, { accountId: id });
  }, []);

  const href = appLink(source, account ? `/cuenta/${account.id}` : '/');
  const s = summary.data;
  const overBudget = Boolean(s?.budgetCents && s.totalCents > s.budgetCents);

  return (
    <WidgetPanel
      title="Expenses"
      onHide={() => hideWidget('Gastos')}
      href={href}
      signal={overBudget}
      settingsContent={<SourceSettings source="moneytracker" />}
    >
      <SourceGate source="moneytracker">
        <div className="flex flex-1 flex-col gap-5">
          {list.length > 1 && (
            <Picker
              label="Account"
              value={account?.id ?? null}
              options={list.map((a) => ({ value: a.id, label: a.name }))}
              onChange={pick}
            />
          )}

          <div className="flex items-center justify-between">
            <button
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              aria-label="Previous month"
              className="flex h-8 w-8 items-center justify-center text-ink-disabled hover:text-ink-display"
            >
              <Icon name="chevronLeft" size={16} />
            </button>
            <span className="nd-label">{monthLabel(month)}</span>
            <button
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              disabled={month >= currentMonth()}
              aria-label="Next month"
              className="flex h-8 w-8 items-center justify-center text-ink-disabled hover:text-ink-display disabled:opacity-30"
            >
              <Icon name="chevronRight" size={16} />
            </button>
          </div>

          {(accounts.error || summary.error) && (
            <p className="nd-caption text-accent">[{accounts.error ?? summary.error}]</p>
          )}
          {accounts.data && list.length === 0 && (
            <p className="nd-caption text-ink-disabled">No expense accounts in Gastos yet.</p>
          )}

          {s && <Donut summary={s} href={href} overBudget={overBudget} />}
        </div>
      </SourceGate>
    </WidgetPanel>
  );
}

/* ============================================================
   Donut — one arc per section, the same reading as the app
   ============================================================ */

const R = 48;
const C = 2 * Math.PI * R;
const LEGEND_ROWS = 5;

function Donut({ summary: s, href, overBudget }: { summary: Summary; href?: string; overBudget: boolean }) {
  const dark = useThemeStore((t) => t.theme === 'dark');
  const parts = s.byCategory.filter((c) => c.total > 0);
  const currency = s.account.currency;

  // A gap only between arcs: a single arc would be a ring with a notch.
  const gap = parts.length > 1 ? 1.6 : 0;
  const shares = parts.map((c) => (c.total / s.totalCents) * C);
  const arcs = parts.map((c, i) => ({
    id: c.id,
    name: c.name,
    color: colorOf(c.color, dark),
    length: Math.max(shares[i] - gap, 0.6),
    offset: shares.slice(0, i).reduce((sum, x) => sum + x, 0),
  }));

  const rest = parts.slice(LEGEND_ROWS);
  const restTotal = rest.reduce((sum, c) => sum + c.total, 0);

  const ring = (
    <div className="relative mx-auto aspect-square w-full max-w-[180px]">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img"
        aria-label={`Spending by section, ${money(s.totalCents, currency)} in total`}>
        <circle cx="60" cy="60" r={R} fill="none" strokeWidth="14" className="stroke-line" />
        {arcs.map((a) => (
          <circle
            key={a.id}
            cx="60"
            cy="60"
            r={R}
            fill="none"
            stroke={a.color}
            strokeWidth="14"
            strokeDasharray={`${a.length.toFixed(2)} ${(C - a.length).toFixed(2)}`}
            strokeDashoffset={(-a.offset).toFixed(2)}
          >
            <title>{`${a.name}: ${money(parts.find((p) => p.id === a.id)?.total ?? 0, currency)}`}</title>
          </circle>
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="nd-label">Total</span>
        <span className={`nd-data mt-1 text-subheading ${overBudget ? 'text-accent' : 'text-ink-display'}`}>
          {money(s.totalCents, currency)}
        </span>
        {s.budgetCents ? (
          <span className="nd-caption mt-0.5 text-ink-disabled">of {money(s.budgetCents, currency)}</span>
        ) : (
          <span className="nd-caption mt-0.5 text-ink-disabled">
            {parts.length} {parts.length === 1 ? 'section' : 'sections'}
          </span>
        )}
      </div>
    </div>
  );

  if (parts.length === 0) {
    return <p className="nd-caption text-ink-disabled">No expenses this month.</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" title="Open in Gastos"
          className="block rounded-card transition-opacity duration-200 ease-nd hover:opacity-80">
          {ring}
        </a>
      ) : (
        ring
      )}

      <ul className="flex flex-col gap-2">
        {parts.slice(0, LEGEND_ROWS).map((c) => (
          <li key={c.id} className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: colorOf(c.color, dark) }} />
            <span className="min-w-0 flex-1 truncate text-body-sm text-ink">{c.name}</span>
            <span className="nd-data text-body-sm text-ink-display">{money(c.total, currency)}</span>
            <span className="nd-data w-10 text-right text-caption text-ink-disabled">
              {Math.round((c.total / s.totalCents) * 100)}%
            </span>
          </li>
        ))}
        {rest.length > 0 && (
          <li className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[2px] bg-line-strong" />
            <span className="min-w-0 flex-1 truncate text-body-sm text-ink-muted">
              {rest.length} more
            </span>
            <span className="nd-data text-body-sm text-ink-muted">{money(restTotal, currency)}</span>
            <span className="nd-data w-10 text-right text-caption text-ink-disabled">
              {Math.round((restTotal / s.totalCents) * 100)}%
            </span>
          </li>
        )}
      </ul>
    </div>
  );
}
