import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdminClient, nextCursor, formatWib} from './admin-client.mjs';

test('adapter uses existing body-token contract and JSON/CSV export formats', async () => {
  const calls = [], token = 'f'.repeat(64);
  const client = createAdminClient({fetchImpl: async (url, options) => {
    const b = JSON.parse(options.body); calls.push({url, options, b});
    if (b.action === 'login') return Response.json({token, expires_in: 28800});
    assert.equal(b.token, token);
    if (b.action === 'export' && b.format === 'csv') return new Response('id,name\r\n1,Fixture');
    return Response.json(b.action === 'export' ? {record: {id: 'fixture'}} : {ok: true});
  }});
  assert.deepEqual(await client.login('fixture', 'dummy'), {expires_in: 28800});
  await client.list({status: 'held', hits: true, before: {id: 'cursor', created_at: 'utc'}});
  await client.hold('id'); await client.publish('id'); await client.softDelete('id');
  await client.watchlist(); await client.saveWatchlist({type: 'keyword', value: 'uji', reason: '', is_active: false});
  assert.deepEqual(await client.exportJson('id'), {id: 'fixture'});
  assert.match(await (await client.exportCsv('id')).text(), /Fixture/);
  await client.logout();
  assert.deepEqual(calls.map(c => c.b.action), ['login','list','hold','publish','delete','watchlist','save_watchlist','export','export','logout']);
  for (const c of calls) {
    assert.equal(c.url, '/api/comment-admin'); assert.equal(c.options.method, 'POST');
    assert.equal(c.options.cache, 'no-store'); assert.equal(c.options.credentials, 'same-origin');
    assert.equal(c.options.headers.Authorization, undefined);
  }
});

test('401 clears token; no automatic retry; logout failure also clears memory', async () => {
  const bodies = []; let unauthorized = true;
  const client = createAdminClient({fetchImpl: async (_url, o) => {
    const b = JSON.parse(o.body); bodies.push(b);
    if (b.action === 'login') return Response.json({token:'f'.repeat(64),expires_in:28800});
    return Response.json({error:'unavailable'}, {status: unauthorized ? 401 : 503});
  }});
  await client.login('fixture','dummy');
  await assert.rejects(client.list(), e => e.status === 401);
  unauthorized = false;
  await assert.rejects(client.list(), e => e.status === 503);
  assert.equal(bodies.at(-1).token, undefined);
  await client.login('fixture','dummy');
  await assert.rejects(client.logout());
  await assert.rejects(client.list());
  assert.equal(bodies.at(-1).token, undefined);
});

test('cursor preserves exact timestamp and handles empty pages; WIB tolerates null', () => {
  assert.equal(nextCursor([]), null);
  assert.deepEqual(nextCursor([{id:'a',created_at:'2026-12-27T03:04:05.123456+00:00'}]),
    {id:'a',created_at:'2026-12-27T03:04:05.123456+00:00'});
  assert.equal(formatWib(null), '—'); assert.equal(formatWib('invalid'), '—');
  assert.match(formatWib('2026-12-27T03:04:05Z'), /10[.:]04/);
});
