import { Router } from 'express';
import { requireAuth } from '../lib/auth.js';
import {
  listSources,
  connectSource,
  disconnectSource,
  fetchFromSource,
  SourceError,
} from '../lib/sources.js';

/**
 * Connected apps (see lib/sources.js).
 *
 *   GET    /api/sources                     what is set up and connected
 *   PUT    /api/sources/:key/token          paste a widget token
 *   DELETE /api/sources/:key/token          forget it
 *   GET    /api/sources/:key/data/<path>    read-only proxy to the app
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

// req.path keeps the percent-encoding, which fetchFromSource needs to split ids
// that contain encoded characters (CamMapTracker's "dgt:176130") correctly.
sourcesRouter.get(/^\/([a-z]+)\/data\/(.+)$/, async (req, res, next) => {
  try {
    const match = /^\/([a-z]+)\/data\/(.+)$/.exec(req.path);
    const upstream = await fetchFromSource(req.user.id, match[1], match[2], req.query);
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
  } catch (err) {
    handle(res, err, next);
  }
});
