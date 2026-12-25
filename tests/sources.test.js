// Connected apps: admin-set URLs, per-user widget tokens and the read-only proxy.
// Runs the real server against a throwaway data dir and a fake upstream app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DATA = mkdtempSync(join(tmpdir(), 'widgethub-test-'));
const PORT = 3099;
const BASE = `http://127.0.0.1:${PORT}`;
const GOOD = `wgt_${'a'.repeat(64)}`;
const OTHER = `wgt_${'b'.repeat(64)}`;

let server;
let fake;
let fakeUrl;
const seen = [];
const jars = {};

// A stand-in for AIUsages/CamMapTracker: answers /api/widget/* for GOOD only.
before(async () => {
  fake = createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization, method: req.method });
    if (req.headers.authorization !== `Bearer ${GOOD}`) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end('{"error":"nope"}');
    }
    if (req.url === '/api/widget') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{"app":"fake","user":{"name":"Ada"}}');
    }
    if (req.url.startsWith('/api/widget/suggestions/')) {
      let sent = '';
      req.on('data', (d) => { sent += d; });
      req.on('end', () => {
        seen.at(-1).body = sent;
        const taken = req.url.includes('/9/');
        res.writeHead(taken ? 409 : 200, { 'content-type': 'application/json' });
        res.end(taken ? '{"error":"already settled"}' : '{"ok":true}');
      });
      return;
    }
    if (req.url.startsWith('/api/widget/quotas')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{"accounts":[]}');
    }
    if (req.url.startsWith('/api/widget/cameras/')) {
      res.writeHead(200, { 'content-type': 'image/jpeg' });
      return res.end(Buffer.from([0xff, 0xd8, 0xff]));
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"error":"not found"}');
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  fakeUrl = `http://127.0.0.1:${fake.address().port}`;

  server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), WIDGETHUB_DATA_DIR: DATA, WIDGETHUB_ADMIN_EMAILS: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (let i = 0; i < 50; i += 1) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) break;
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  // First account is the admin; the second is a plain user.
  await call('admin', 'POST', '/api/auth/register', { name: 'Ad', surname: 'Min', email: 'admin@example.com', password: 'password123' });
  await call('admin', 'PUT', '/api/admin/registration', { open: true });
  await call('user', 'POST', '/api/auth/register', { name: 'Us', surname: 'Er', email: 'user@example.com', password: 'password123' });
});

after(() => {
  server?.kill();
  fake?.close();
  rmSync(DATA, { recursive: true, force: true });
});

async function call(who, method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', cookie: jars[who] || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set && who) jars[who] = set.split(';')[0];
  const type = res.headers.get('content-type') || '';
  return {
    status: res.status,
    type,
    body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()),
  };
}

test('only admins set app URLs, and only http(s) without credentials', async () => {
  assert.equal((await call('user', 'PUT', '/api/admin/sources/aiusages', { url: fakeUrl })).status, 403);
  assert.equal((await call('admin', 'PUT', '/api/admin/sources/aiusages', { url: 'file:///etc/passwd' })).status, 400);
  assert.equal((await call('admin', 'PUT', '/api/admin/sources/aiusages', { url: 'http://u:p@host' })).status, 400);
  assert.equal((await call('admin', 'PUT', '/api/admin/sources/nope', { url: fakeUrl })).status, 404);
  const r = await call('admin', 'PUT', '/api/admin/sources/aiusages', { url: `${fakeUrl}/` });
  assert.equal(r.status, 200);
  assert.equal(r.body.sources.find((s) => s.key === 'aiusages').url, fakeUrl);
  await call('admin', 'PUT', '/api/admin/sources/cammaptracker', { url: fakeUrl });
});

test('a pasted token is checked with the app before it is kept', async () => {
  assert.equal((await call('user', 'PUT', '/api/sources/aiusages/token', { token: 'nonsense' })).status, 400);
  assert.equal((await call('user', 'PUT', '/api/sources/aiusages/token', { token: OTHER })).status, 400);
  const r = await call('user', 'PUT', '/api/sources/aiusages/token', { token: GOOD });
  assert.equal(r.status, 200);
  assert.equal(r.body.source.connected, true);
  assert.equal(r.body.source.account, 'Ada');
});

test('the browser never gets the token back', async () => {
  const r = await call('user', 'GET', '/api/sources');
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.body).includes(GOOD));
  const ai = r.body.sources.find((s) => s.key === 'aiusages');
  assert.equal(ai.connected, true);
  assert.equal(r.body.sources.find((s) => s.key === 'atalaya').configured, false);
});

test('the proxy forwards whitelisted GETs with the user token', async () => {
  seen.length = 0;
  const r = await call('user', 'GET', '/api/sources/aiusages/data/quotas?month=2026-12&evil=1');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { accounts: [] });
  assert.equal(seen[0].auth, `Bearer ${GOOD}`);
  assert.equal(seen[0].url, '/api/widget/quotas?month=2026-12', 'unknown query params are dropped');
});

test('paths outside the whitelist, dot segments and other users are refused', async () => {
  seen.length = 0;
  assert.equal((await call('user', 'GET', '/api/sources/aiusages/data/accounts')).status, 404);
  assert.equal((await call('user', 'GET', '/api/sources/aiusages/data/quotas/..%2F..%2Fadmin')).status, 404);
  assert.equal((await call('user', 'GET', '/api/sources/aiusages/data/%2E%2E')).status, 404);
  assert.equal((await call('user', 'POST', '/api/sources/aiusages/data/quotas')).status, 404);
  assert.equal(seen.length, 0, 'nothing reached the app');
  // The admin has not connected AIUsages: their own data, not the user's.
  assert.equal((await call('admin', 'GET', '/api/sources/aiusages/data/quotas')).status, 409);
  assert.equal((await call(null, 'GET', '/api/sources/aiusages/data/quotas')).status, 401);
});

test('ids with encoded characters reach the app encoded once', async () => {
  await call('user', 'PUT', '/api/sources/cammaptracker/token', { token: GOOD });
  seen.length = 0;
  const r = await call('user', 'GET', '/api/sources/cammaptracker/data/cameras/dgt%3A176130/image?t=1');
  assert.equal(r.status, 200);
  assert.equal(r.type, 'image/jpeg');
  assert.deepEqual([...r.body], [0xff, 0xd8, 0xff]);
  assert.equal(seen[0].url, '/api/widget/cameras/dgt%3A176130/image');
});

test('only the listed actions can be posted, as JSON and with the user token', async () => {
  await call('admin', 'PUT', '/api/admin/sources/argos', { url: fakeUrl });
  await call('user', 'PUT', '/api/sources/argos/token', { token: GOOD });
  seen.length = 0;
  const ok = await call('user', 'POST', '/api/sources/argos/data/suggestions/7/accept', { photo: 'x' });
  assert.equal(ok.status, 200);
  assert.deepEqual(seen.map(({ url, method, auth, body }) => ({ url, method, auth, body })), [
    { url: '/api/widget/suggestions/7/accept', method: 'POST', auth: `Bearer ${GOOD}`, body: '{"photo":"x"}' },
  ]);
  assert.equal((await call('user', 'POST', '/api/sources/argos/data/suggestions/8/reject', {})).status, 200);
  const taken = await call('user', 'POST', '/api/sources/argos/data/suggestions/9/accept', {});
  assert.equal(taken.status, 409, 'the refusal of the app reaches the widget');
  assert.equal(taken.body.error, 'already settled');

  seen.length = 0;
  for (const path of ['environments', 'suggestions/7/delete', 'suggestions/7', 'suggestions/x/accept', 'suggestions/7%2Faccept', 'suggestions/7/accept/..']) {
    assert.equal((await call('user', 'POST', `/api/sources/argos/data/${path}`, {})).status, 404, path);
  }
  assert.equal((await call('user', 'GET', '/api/sources/argos/data/suggestions/7/accept')).status, 404, 'an action is not readable');
  assert.equal((await call('user', 'POST', '/api/sources/aiusages/data/quotas', {})).status, 404, 'other apps stay read-only');
  assert.equal((await call(null, 'POST', '/api/sources/argos/data/suggestions/7/accept', {})).status, 401);
  assert.equal((await call('admin', 'POST', '/api/sources/argos/data/suggestions/7/accept', {})).status, 409, 'not connected');
  // A cross-site form can only send these types: refused before it goes out.
  const form = await fetch(`${BASE}/api/sources/argos/data/suggestions/7/accept`, { method: 'POST', headers: { cookie: jars.user, 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(form.status, 415);
  assert.equal(seen.length, 0, 'nothing reached the app');
});

test('a token revoked in the app comes back as 424, and disconnect forgets it', async () => {
  // Simulate the revocation: the fake app only knows GOOD, so store OTHER directly.
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(DATA, 'app.db'));
  db.prepare("UPDATE source_tokens SET token = ? WHERE source = 'aiusages'").run(OTHER);
  db.close();
  assert.equal((await call('user', 'GET', '/api/sources/aiusages/data/quotas')).status, 424);

  assert.equal((await call('user', 'DELETE', '/api/sources/aiusages/token')).status, 200);
  const list = await call('user', 'GET', '/api/sources');
  assert.equal(list.body.sources.find((s) => s.key === 'aiusages').connected, false);
  assert.equal((await call('user', 'GET', '/api/sources/aiusages/data/quotas')).status, 409);
});
