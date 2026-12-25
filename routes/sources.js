import { Router } from 'express';
import { requireAuth } from '../lib/auth.js';
import {
  listSources,
  connectSource,
  disconnectSource,
  fetchFromSource,
  sendToSource,
  SourceError,
} from '../lib/sources.js';

/**
 * Connected apps (see lib/sources.js).
 *
 *   GET    /api/sources                     what is set up and connected
 *   PUT    /api/sources/:key/token          paste a widget token
 *   DELETE /api/sources/:key/token          forget it
 *   GET    /api/sources/:key/data/<path>    proxy to the app, whitelisted reads
 *   POST   /api/sources/:key/data/<path>    the same for the few whitelisted actions
 */
export const sourcesRouter = Router();

sourcesRouter.use(requireAuth);

function handle(res, err, next) {
  if (err instanceof SourceError) return res.status(err.status).json({ error: err.message });
  next(err);
}

sourcesRouter.get('/', (req, res) => {
  res.json({ sources: listSources(req.user.id) });
});

sourcesRouter.put('/:key/token', async (req, res, next) => {
  try {
    res.json({ source: await connectSource(req.user.id, req.params.key, req.body?.token) });
  } catch (err) {
    handle(res, err, next);
  }
});

sourcesRouter.delete('/:key/token', (req, res, next) => {
  try {
    disconnectSource(req.user.id, req.params.key);
    res.json({ ok: true });
  } catch (err) {
    handle(res, err, next);
  }
});

const MAX_BYTES = 5 * 1024 * 1024;

const DATA_PATH = /^\/([a-z]+)\/data\/(.+)$/;

async function relay(res, upstream) {
  const type = upstream.headers.get('content-type') || '';
  const body = Buffer.from(await upstream.arrayBuffer());
  if (body.length > MAX_BYTES) throw new SourceError('The app sent too much data', 502);

  if (type.startsWith('image/')) {
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'private, max-age=30');
    return res.status(upstream.status).end(body);
  }
  if (!type.includes('application/json')) {
    throw new SourceError(`The app answered ${upstream.status} without JSON`, 502);
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(upstream.status).type('application/json').end(body);
}

// req.path keeps the percent-encoding, which safePathOf needs to split ids
// that contain encoded characters (CamMapTracker's "dgt:176130") correctly.
sourcesRouter.get(DATA_PATH, async (req, res, next) => {
  try {
    const [, key, path] = DATA_PATH.exec(req.path);
    await relay(res, await fetchFromSource(req.user.id, key, path, req.query));
  } catch (err) {
    handle(res, err, next);
  }
});

sourcesRouter.post(DATA_PATH, async (req, res, next) => {
  try {
    // JSON only: a form on another site cannot send it without a preflight.
    if (!req.is('application/json')) throw new SourceError('Send JSON', 415);
    const [, key, path] = DATA_PATH.exec(req.path);
    await relay(res, await sendToSource(req.user.id, key, path, req.body));
  } catch (err) {
    handle(res, err, next);
  }
});
