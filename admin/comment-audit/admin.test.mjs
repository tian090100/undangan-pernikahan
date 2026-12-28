import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {
  displayStatus, validateWatch, isCanonicalCidr, pageState, errorMessage,
} from './helpers.mjs';

test('deleted_at wins over moderation_status', () => {
  assert.equal(displayStatus({moderation_status: 'published', deleted_at: '2026-01-01'}), 'deleted');
  assert.equal(displayStatus({moderation_status: 'published', deleted_at: null}), 'published');
  assert.equal(displayStatus({moderation_status: 'held', deleted_at: null}), 'held');
  assert.equal(displayStatus({}), 'held');
});

test('watchlist validation follows API.md', () => {
  assert.equal(validateWatch({type: 'ip', value: '192.0.2.10', reason: '', is_active: true}), '');
  assert.match(validateWatch({type: 'ip', value: '192.0.2.0/24', reason: '', is_active: true}), /tanpa \/prefix/);
  assert.equal(isCanonicalCidr('192.0.2.0/24'), true);
  assert.equal(isCanonicalCidr('192.0.2.10/24'), false);
  assert.equal(validateWatch({type: 'fingerprint', value: 'a'.repeat(64), reason: '', is_active: false}), '');
  assert.match(validateWatch({type: 'fingerprint', value: 'A'.repeat(64), reason: '', is_active: true}), /hex huruf kecil/);
  assert.equal(validateWatch({
    type: 'visitor', value: '00000000-0000-4000-8000-000000000002', reason: '', is_active: true,
  }), '');
  assert.match(validateWatch({type: 'keyword', value: '  ', reason: '', is_active: true}), /wajib/);
  assert.match(validateWatch({type: 'keyword', value: 'x', reason: '', is_active: 'yes'}), /boolean/);
});

test('pagination state: full page may have more, short page ends', () => {
  assert.deepEqual(pageState(100), {hasMore: true, ended: false});
  assert.deepEqual(pageState(40), {hasMore: false, ended: true});
  assert.deepEqual(pageState(0), {hasMore: false, ended: true});
});

test('error messages map HTTP status without leaking server detail', () => {
  assert.match(errorMessage({status: 401}), /login kembali/);
  assert.match(errorMessage({status: 403}), /izin/);
  assert.match(errorMessage({status: 429}), /terkunci/);
  assert.match(errorMessage({status: 503}), /tidak tersedia/);
});

test('frontend renders safely and keeps the session token in memory only', async () => {
  const js = await readFile(new URL('./admin.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.doesNotMatch(js, /localStorage|sessionStorage/);
  assert.doesNotMatch(js + html, /service[_-]?role|SUPABASE|analytics|session.?replay/i);
  assert.match(js, /textContent/);
});

test('preview mock: auth, pagination beyond 100, filters, moderation, export, watchlist', async (t) => {
  const port = 43173;
  const child = spawn(process.execPath, ['preview.mjs'], {
    cwd: new URL('.', import.meta.url),
    env: {...process.env, PORT: String(port)},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('Preview audit ucapan')) resolve();
    });
    child.on('exit', () => reject(new Error('preview exited early')));
    setTimeout(() => reject(new Error('preview start timeout')), 5000);
  });

  const base = `http://127.0.0.1:${port}`;
  const call = async (body) => {
    const res = await fetch(`${base}/api/comment-admin`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
    });
    return {res, data: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text()};
  };

  assert.equal((await call({action: 'login', username: 'admin-fixture', password: 'salah'})).res.status, 401);
  assert.equal((await call({action: 'login', username: 'locked', password: 'fixture'})).res.status, 429);
  assert.equal((await call({action: 'login', username: 'noacl', password: 'fixture'})).res.status, 403);

  const login = await call({action: 'login', username: 'admin-fixture', password: 'fixture'});
  assert.equal(login.res.status, 200);
  const token = login.data.token;
  assert.match(token, /^[0-9a-f]{64}$/);

  // Walk every page: 240 fixture records, never capped at the first 100.
  const seen = new Set();
  let before = null;
  let pages = 0;
  for (;;) {
    const {data} = await call({action: 'list', token, status: 'all', hits: false, before});
    pages += 1;
    for (const record of data.comments) {
      assert.equal(seen.has(record.id), false, `duplicate ${record.id}`);
      seen.add(record.id);
    }
    if (data.comments.length < 100) break;
    const last = data.comments.at(-1);
    before = {created_at: last.created_at, id: last.id};
    assert.ok(pages < 10, 'pagination did not terminate');
  }
  assert.equal(seen.size, 240);
  assert.equal(pages, 3);

  const held = await call({action: 'list', token, status: 'held', hits: true, before: null});
  assert.ok(held.data.comments.length > 0);
  assert.ok(held.data.comments.every((c) => !c.deleted_at && c.moderation_status === 'held'
    && c.match_reasons.length > 0));

  const deleted = await call({action: 'list', token, status: 'deleted', hits: false, before: null});
  assert.ok(deleted.data.comments.length > 0);
  assert.ok(deleted.data.comments.every((c) => c.deleted_at));

  const target = held.data.comments[0];
  assert.equal((await call({action: 'publish', token, id: target.id})).res.status, 200);
  const afterPublish = await call({action: 'list', token, status: 'published', hits: false, before: null});
  assert.ok(afterPublish.data.comments.some((c) => c.id === target.id && !c.deleted_at));
  assert.equal((await call({action: 'delete', token, id: target.id})).res.status, 200);
  assert.equal((await call({action: 'publish', token, id: target.id})).res.status, 200);

  const exported = await call({action: 'export', token, id: target.id, format: 'json'});
  assert.equal(exported.data.record.id, target.id);
  assert.ok(exported.data.record.timestamp_utc);
  assert.match(exported.data.record.timestamp_wib, /WIB$/);

  const csvRes = await fetch(`${base}/api/comment-admin`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({action: 'export', token, id: target.id, format: 'csv'}),
  });
  assert.match(csvRes.headers.get('content-type'), /text\/csv/);
  const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
  assert.deepEqual([...csvBytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'CSV must start with UTF-8 BOM');

  const saved = await call({
    action: 'save_watchlist', token,
    watch: {type: 'keyword', value: 'uji tahan', reason: 'Diubah dari tes', is_active: false},
  });
  assert.equal(saved.res.status, 200);
  const watch = await call({action: 'watchlist', token});
  const entries = watch.data.watchlist.filter((w) => w.type === 'keyword' && w.value === 'uji tahan');
  assert.equal(entries.length, 1, 'upsert must not duplicate');
  assert.equal(entries[0].is_active, false);
  assert.equal(entries[0].reason, 'Diubah dari tes');

  assert.equal((await call({action: 'logout', token})).res.status, 200);
  assert.equal((await call({action: 'list', token, status: 'all', hits: false, before: null})).res.status, 401);

  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Audit Ucapan/);
});
