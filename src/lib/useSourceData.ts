import { useCallback, useEffect, useState } from 'react';
import { sourceGet, useSources, type SourceKey } from './sources';

interface SourceData<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

interface Settled<T> {
  request: string;
  data: T | null;
  error: string | null;
}

/**
 * Reads `path` from a connected app and re-reads it every `everyMs` while the
 * tab is visible. `path === null` means "not yet": nothing is fetched (a widget
 * that still has to pick which account or machine to show).
 *
 * State only changes when a request settles, and a reply that arrives after a
 * newer request was made is dropped, so a slow answer for the previous account
 * can never overwrite the current one.
 */
export function useSourceData<T>(
  key: SourceKey,
  path: string | null,
  query?: Record<string, string | number | undefined>,
  everyMs = 0,
): SourceData<T> {
  const connected = useSources((s) => Boolean(s.sources[key]?.connected));
  const [tick, setTick] = useState(0);
  const [settled, setSettled] = useState<Settled<T>>({ request: '', data: null, error: null });
  const queryKey = JSON.stringify(query ?? {});
  const request = connected && path !== null ? `${key}|${path}|${queryKey}|${tick}` : '';

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!request || path === null) return;
    let current = true;
    sourceGet<T>(key, path, JSON.parse(queryKey) as Record<string, string>)
      .then((data) => {
        if (current) setSettled({ request, data, error: null });
      })
      .catch((err: unknown) => {
        if (!current) return;
        // Keep the last good data on screen; show the error next to it.
        setSettled((prev) => ({
          request,
          data: prev.data,
          error: err instanceof Error ? err.message : String(err),
        }));
      });
    return () => {
      current = false;
    };
  }, [request, key, path, queryKey]);

  useEffect(() => {
    if (!everyMs || !request) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, everyMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // `request` changes on every tick; only start and stop on what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everyMs, connected, path, reload]);

  return {
    data: request ? settled.data : null,
    error: request ? settled.error : null,
    loading: Boolean(request) && settled.request !== request,
    reload,
  };
}
