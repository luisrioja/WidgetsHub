/**
 * Dates as the connected apps send them: SQLite's "YYYY-MM-DD HH:MM:SS" (UTC,
 * no zone) or full ISO 8601. Returns epoch ms, or null.
 */
export function parseServerDate(value: string | null | undefined): number | null {
  if (!value) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

function span(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 && h < 10 ? `${h}h ${m % 60}m` : `${h}h`;
  return `${Math.round(h / 24)}d`;
}

/** "5m ago". */
export function formatAgo(then: number, now = Date.now()): string {
  return now - then < 30_000 ? 'just now' : `${span(now - then)} ago`;
}

/** "in 2h 14m", or "now" once it has passed. */
export function formatIn(then: number, now = Date.now()): string {
  return then <= now ? 'now' : `in ${span(then - now)}`;
}
