import { db, getSetting, setSetting } from './db.js';

/**
 * Data from the owner's other apps, shown in widgets.
 *
 * Each app exposes a `/api/widget/*` API behind a per-user widget
 * token (`wgt_` + 64 hex) that the user creates in that app and pastes here.
 * The browser never talks to those apps: it asks this server, which adds the
 * stored token and forwards the request. So no CORS, no third-party cookies,
 * and the token never reaches the browser.
 *
 * Only the paths listed per source can be reached: `paths` with GET, and the few
 * `actions` with POST. An action also needs the user to have allowed it for that
 * token in the app, which is the one that decides. The base
 * URL of each app is set by an admin, never by a user, so nobody can point
 * this server at an arbitrary address. Nothing host-specific lives in this
 * repository: the URLs are stored in the database (Admin → Connected apps).
 */

export class SourceError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const SEGMENT = '[^/]{1,200}';

/** The apps a widget can read from, and the only paths (GET) and actions (POST) each one allows. */
export const SOURCES = {
  aiusages: {
    name: 'AIUsages',
    tokenPage: '/',
    tokenHint: 'Settings → Widgets',
    paths: [/^quotas$/],
  },
  moneytracker: {
    name: 'Gastos',
    tokenPage: '/',
    tokenHint: 'Your profile → Widgets',
    paths: [/^accounts$/, /^accounts\/\d{1,10}\/summary$/],
  },
  atalaya: {
    name: 'Atalaya',
    tokenPage: '/widgets',
    tokenHint: 'Widgets',
    paths: [/^maquinas$/, new RegExp(`^maquinas/${SEGMENT}$`)],
  },
  cammaptracker: {
    name: 'CamMapTracker',
    tokenPage: '/cuenta',
    tokenHint: 'Account → Widgets',
    paths: [
      /^cameras$/,
      /^favorites$/,
      new RegExp(`^cameras/${SEGMENT}$`),
      new RegExp(`^cameras/${SEGMENT}/image$`),
    ],
  },
  argos: {
    name: 'Argos',
    tokenPage: '/cuenta',
    tokenHint: 'Tu cuenta → Widgets',
    paths: [
      /^environments$/,
      /^environments\/\d{1,10}\/(shelf|alerts|suggestions)$/,
      /^environments\/\d{1,10}\/events\/latest$/,
      /^photos\/[a-f0-9]{24}$/,
    ],
    actions: [/^suggestions\/\d{1,10}\/(accept|reject)$/],
  },
};

const TOKEN_RE = /^wgt_[0-9a-f]{64}$/;
const TIMEOUT_MS = 10_000;

export function sourceOf(key) {
  const source = Object.hasOwn(SOURCES, key) ? SOURCES[key] : null;
  if (!source) throw new SourceError('Unknown app', 404);
  return source;
}

/* ------------------------------------------------------------------ *
 * Base URLs (admin)
 * ------------------------------------------------------------------ */

const urlKey = (key) => `source_url:${key}`;

export function getSourceUrl(key) {
  return getSetting(urlKey(key), '') || '';
}

/** Accepts an http(s) origin with an optional path; stores it without the trailing slash. */
export function setSourceUrl(key, raw) {
  sourceOf(key);
  const text = String(raw ?? '').trim();
  if (!text) {
    setSetting(urlKey(key), '');
    return '';
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new SourceError('That is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SourceError('Only http and https URLs are allowed');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new SourceError('The URL must not carry credentials, a query or a fragment');
  }
  const clean = `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  setSetting(urlKey(key), clean);
  return clean;
}

export function listSourceUrls() {
  return Object.entries(SOURCES).map(([key, s]) => ({ key, name: s.name, url: getSourceUrl(key) }));
}

/* ------------------------------------------------------------------ *
 * Tokens (per user)
 * ------------------------------------------------------------------ */

function readToken(userId, key) {
  return db
    .prepare('SELECT token, account FROM source_tokens WHERE user_id = ? AND source = ?')
    .get(userId, key);
}

/** What the browser may know: never the token itself. */
export function listSources(userId) {
  const rows = db
    .prepare('SELECT source, account, updated_at FROM source_tokens WHERE user_id = ?')
    .all(userId);
  const byKey = new Map(rows.map((r) => [r.source, r]));
  return Object.entries(SOURCES).map(([key, s]) => {
    const url = getSourceUrl(key);
    const row = byKey.get(key);
    return {
      key,
      name: s.name,
      configured: Boolean(url),
      url: url || null,
      tokenUrl: url ? `${url}${s.tokenPage}` : null,
      tokenHint: s.tokenHint,
      connected: Boolean(row),
      account: row?.account ?? null,
      connectedAt: row?.updated_at ?? null,
    };
  });
}

async function upstream(key, path, token, { query = '', body } = {}) {
  const base = getSourceUrl(key);
  if (!base) throw new SourceError(`${SOURCES[key].name} is not set up yet. An admin has to add its URL.`, 409);
  let res;
  try {
    res = await fetch(`${base}/api/widget${path ? `/${path}` : ''}${query}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json, image/*',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err?.name === 'TimeoutError' ? 'took too long to answer' : 'cannot be reached';
    throw new SourceError(`${SOURCES[key].name} ${reason}`, 502);
  }
  return res;
}

/** Checks a pasted token against the app before keeping it. */
export async function connectSource(userId, key, token) {
  const source = sourceOf(key);
  const clean = String(token ?? '').trim();
  if (!TOKEN_RE.test(clean)) {
    throw new SourceError('A widget token looks like wgt_ followed by 64 characters');
  }
  const res = await upstream(key, '', clean);
  if (res.status === 401) throw new SourceError(`${source.name} does not recognise that token`, 400);
  if (!res.ok) throw new SourceError(`${source.name} answered ${res.status}`, 502);
  const who = await res.json().catch(() => null);
  const account = typeof who?.user?.name === 'string' ? who.user.name.slice(0, 80) : null;

  db.prepare(
    `INSERT INTO source_tokens (user_id, source, token, account, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, source) DO UPDATE
       SET token = excluded.token, account = excluded.account, updated_at = excluded.updated_at`,
  ).run(userId, key, clean, account);
  return listSources(userId).find((s) => s.key === key);
}

export function disconnectSource(userId, key) {
  sourceOf(key);
  db.prepare('DELETE FROM source_tokens WHERE user_id = ? AND source = ?').run(userId, key);
}

/** Query parameters a widget may pass on. Everything else is dropped. */
const ALLOWED_QUERY = new Set(['bbox', 'limit', 'month', 'eventos']);

function cleanQuery(query) {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (ALLOWED_QUERY.has(k) && typeof v === 'string' && v.length <= 200) out.set(k, v);
  }
  const text = out.toString();
  return text ? `?${text}` : '';
}

/** The path to ask the app for, or a 404 if it is not one of `allowed`. */
function safePathOf(rawPath, allowed) {
  // The path arrives still percent-encoded. Decode it one segment at a time and
  // refuse anything that could step outside /api/widget: an encoded "/", a dot
  // segment or a control character.
  const segments = [];
  for (const raw of String(rawPath ?? '').split('/')) {
    let seg;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      throw new SourceError('That data is not available to widgets', 404);
    }
    if (!seg || seg === '.' || seg === '..' || /[\/\u0000-\u001f]/.test(seg)) {
      throw new SourceError('That data is not available to widgets', 404);
    }
    segments.push(seg);
  }
  const decoded = segments.join('/');
  if (!allowed.some((re) => re.test(decoded))) {
    throw new SourceError('That data is not available to widgets', 404);
  }
  return segments.map(encodeURIComponent).join('/');
}

async function forward(userId, key, safePath, options) {
  const source = sourceOf(key);
  const row = readToken(userId, key);
  if (!row) throw new SourceError(`Connect ${source.name} first`, 409);

  const res = await upstream(key, safePath, row.token, options);
  if (res.status === 401) {
    throw new SourceError(`${source.name} no longer accepts your token. Paste a new one.`, 424);
  }
  return res;
}

/**
 * Forwards one whitelisted GET to the app with the user's token. Returns the
 * upstream Response for the route to relay, or throws a SourceError.
 */
export async function fetchFromSource(userId, key, rawPath, query) {
  const path = safePathOf(rawPath, sourceOf(key).paths);
  return forward(userId, key, path, { query: cleanQuery(query) });
}

/** Same, for one whitelisted action (POST). Never retried: it may have been applied. */
export async function sendToSource(userId, key, rawPath, body) {
  const path = safePathOf(rawPath, sourceOf(key).actions ?? []);
  return forward(userId, key, path, { body: body ?? {} });
}
