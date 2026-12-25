import { create } from 'zustand';
import { api, ApiError } from './api';

/**
 * Connected apps: widgets that show data from the owner's other apps.
 *
 * The browser only ever talks to this server. `/api/sources/:key/data/…` is a
 * proxy that adds the widget token the user pasted for that app, so the token
 * never reaches the browser and there is no cross-origin request. It reads, and
 * posts the few actions whitelisted in the server's lib/sources.js.
 */

export type SourceKey = 'aiusages' | 'moneytracker' | 'atalaya' | 'cammaptracker' | 'argos';

export interface SourceInfo {
  key: SourceKey;
  name: string;
  /** An admin has set the app's URL. */
  configured: boolean;
  /** The app's public URL, for "open in the app" links. */
  url: string | null;
  /** Where in the app the widget token is created. */
  tokenUrl: string | null;
  tokenHint: string;
  connected: boolean;
  /** Name of the app account the token belongs to. */
  account: string | null;
  connectedAt: string | null;
}

interface SourcesState {
  sources: Partial<Record<SourceKey, SourceInfo>>;
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  connect: (key: SourceKey, token: string) => Promise<void>;
  disconnect: (key: SourceKey) => Promise<void>;
}

let inflight: Promise<void> | null = null;

export const useSources = create<SourcesState>()((set) => ({
  sources: {},
  loaded: false,
  error: null,

  // Four widgets ask at mount; one request answers all of them.
  load: () => {
    inflight ??= api
      .get<{ sources: SourceInfo[] }>('/api/sources')
      .then(({ sources }) => {
        set({
          sources: Object.fromEntries(sources.map((s) => [s.key, s])),
          loaded: true,
          error: null,
        });
      })
      .catch((err: unknown) => {
        set({ loaded: true, error: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  },

  connect: async (key, token) => {
    const { source } = await api.put<{ source: SourceInfo }>(`/api/sources/${key}/token`, {
      token,
    });
    set((s) => ({ sources: { ...s.sources, [key]: source } }));
  },

  disconnect: async (key) => {
    await api.del(`/api/sources/${key}/token`);
    set((s) => {
      const prev = s.sources[key];
      if (!prev) return s;
      return {
        sources: { ...s.sources, [key]: { ...prev, connected: false, account: null } },
      };
    });
  },
}));

/** URL of a piece of data from an app, through this server's proxy. */
export function sourceUrl(
  key: SourceKey,
  path: string,
  query?: Record<string, string | number | undefined>,
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  const tail = qs.toString();
  return `/api/sources/${key}/data/${path}${tail ? `?${tail}` : ''}`;
}

/** Reads JSON from an app. A 424 means the app no longer accepts the token. */
export async function sourceGet<T>(
  key: SourceKey,
  path: string,
  query?: Record<string, string | number | undefined>,
): Promise<T> {
  try {
    return await api.get<T>(sourceUrl(key, path, query));
  } catch (err) {
    // The stored token was revoked in the app: show the connect form again.
    if (err instanceof ApiError && (err.status === 424 || err.status === 409)) {
      void useSources.getState().load();
    }
    throw err;
  }
}

/** Asks an app to do one of its whitelisted actions. */
export async function sourcePost(key: SourceKey, path: string, body: unknown = {}): Promise<void> {
  try {
    await api.post(sourceUrl(key, path), body);
  } catch (err) {
    if (err instanceof ApiError && err.status === 424) void useSources.getState().load();
    throw err;
  }
}

/** Opens a path of the app in a new tab, if its URL is known. */
export function appLink(source: SourceInfo | undefined, path = '/'): string | undefined {
  return source?.url ? `${source.url}${path}` : undefined;
}
