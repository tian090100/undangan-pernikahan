// Local preview ONLY: static server + in-memory mock of POST /api/comment-admin.
// Dummy data, no database, no production access. Do not deploy this file.
// Run: node preview.mjs  ->  http://127.0.0.1:4173/
// Login fixture: username "admin-fixture", password "fixture"
// Other fixture logins: "locked"/"fixture" -> 429, "noacl"/"fixture" -> 403.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {validateWatch, normalizeWatch} from './helpers.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const fixtures = JSON.parse(await readFile(join(root, 'fixtures.json'), 'utf8'));

function uuid(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

const comments = [...fixtures.list.comments];
const baseTime = Date.parse('2026-12-24T00:00:00Z');
for (let i = 0; i < 237; i += 1) {
  const status = i % 11 === 0 ? 'deleted' : (i % 3 === 0 ? 'held' : 'published');
  const created = new Date(baseTime - i * 37 * 60_000).toISOString();
  const hit = i % 17 === 0;
  comments.push({
    id: uuid(1000 + i),
    created_at: created,
    name: i === 1 ? 'Tamu fixture <b>teks aman</b>' : `Tamu fixture ${i + 1}`,
    attendance: ['Hadir', 'Belum dapat memastikan', 'Berhalangan hadir'][i % 3],
    guests: (i % 4) + 1,
    message: i === 0
      ? `Ucapan fixture sangat panjang untuk uji teks. ${'Selamat dan bahagia selalu. '.repeat(24)}`
      : i === 1
        ? 'Contoh payload yang harus tampil sebagai teks: <script>alert("x")</script> & <img src=x onerror=alert(1)>'
        : `Ucapan dummy nomor ${i + 1} untuk pengujian pagination dan filter.`,
    is_hidden: status !== 'published',
    moderation_status: status === 'published' ? 'published' : 'held',
    deleted_at: status === 'deleted' ? created : null,
    received_at: created,
    invitation_id: 'kokoh-jelita',
    ip_address: `192.0.2.${(i % 250) + 1}`,
    ip_source: 'vercel:x-forwarded-for',
    source_port: null,
    source_port_status: 'not_exposed_by_vercel',
    user_agent: 'Mozilla/5.0 (Fixture preview; dummy)',
    client_hints: {ua: 'Fixture browser', platform: 'Fixture OS', mobile: '?1'},
    accept_language: 'id-ID,id;q=0.9',
    referer_path: 'https://example.invalid/wedding/kokoh-jelita/',
    page_url: 'https://example.invalid/wedding/kokoh-jelita/?to=Tamu+Fixture',
    guest_label: 'Tamu Fixture',
    request_id: `fixture-request-${i}`,
    visitor_id: uuid(5000 + (i % 40)),
    session_id: uuid(6000 + i),
    browser_id: null,
    fingerprint_hash: 'b'.repeat(64),
    fingerprint_summary: {screen: '390x844', viewport: '390x720', timezone: 'Asia/Jakarta', language: 'id-ID', platform: 'Fixture'},
    match_reasons: hit
      ? [{id: uuid(9000 + i), type: 'cidr', value: '192.0.2.0/24', reason: 'Fixture preview'}]
      : [],
    enrichment: {status: 'done', provider: 'fixture', snapshot_at: created, asn: 64500, isp: 'Example network — dummy', city: 'Kota contoh — bukan lokasi nyata', country: 'Indonesia', vpn: null, proxy: null},
    alert_status: hit ? 'server_log' : null,
    evidence_preserved: hit,
  });
}
comments.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));

let watchlist = [
  ...fixtures.watchlist.watchlist,
  {id: uuid(9101), type: 'cidr', value: '192.0.2.0/24', reason: 'Fixture preview', is_active: true, created_at: '2026-12-27T02:00:00Z'},
  {id: uuid(9102), type: 'keyword', value: 'contoh nonaktif', reason: 'Fixture preview', is_active: false, created_at: '2026-12-27T01:00:00Z'},
];
const sessions = new Set();

function sendJson(res, status, body) {
  res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(body));
}

function csvCell(value) {
  let s = value === null || value === undefined ? ''
    : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}

function exportRecord(record) {
  return {
    ...record,
    timestamp_utc: record.created_at,
    timestamp_wib: `${new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'long',
    }).format(new Date(record.created_at))} WIB`,
  };
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error('too-large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function handleApi(req, res) {
  let body;
  try {
    body = await readBody(req);
  } catch {
    return sendJson(res, 503, {error: 'unavailable'});
  }
  const {action} = body;

  if (action === 'login') {
    const username = String(body.username || '').trim().toLowerCase();
    if (username === 'locked' && body.password === 'fixture') {
      return sendJson(res, 429, {error: 'unauthorized'});
    }
    if (username === 'noacl' && body.password === 'fixture') {
      return sendJson(res, 403, {error: 'forbidden'});
    }
    if (username !== 'admin-fixture' || body.password !== 'fixture') {
      return sendJson(res, 401, {error: 'unauthorized'});
    }
    const token = randomBytes(32).toString('hex');
    sessions.add(token);
    return sendJson(res, 200, {token, expires_in: 28800});
  }

  if (!sessions.has(body.token)) return sendJson(res, 401, {error: 'unauthorized'});

  if (action === 'logout') {
    sessions.delete(body.token);
    return sendJson(res, 200, {ok: true});
  }

  if (action === 'list') {
    const {status = 'all', hits = false, before = null} = body;
    if (!['all', 'published', 'held', 'deleted'].includes(status)) {
      return sendJson(res, 400, {error: 'invalid'});
    }
    let rows = comments.filter((c) => {
      if (status === 'deleted' && !c.deleted_at) return false;
      if (status === 'published' && (c.deleted_at || c.moderation_status !== 'published')) return false;
      if (status === 'held' && (c.deleted_at || c.moderation_status !== 'held')) return false;
      if (hits && !(Array.isArray(c.match_reasons) && c.match_reasons.length)) return false;
      return true;
    });
    if (before?.created_at && before?.id) {
      rows = rows.filter((c) => c.created_at < before.created_at
        || (c.created_at === before.created_at && c.id < before.id));
    }
    return sendJson(res, 200, {comments: rows.slice(0, 100)});
  }

  if (['hold', 'publish', 'delete'].includes(action)) {
    const record = comments.find((c) => c.id === body.id);
    if (!record) return sendJson(res, 400, {error: 'not_found'});
    if (action === 'hold') {
      record.is_hidden = true; record.moderation_status = 'held'; record.deleted_at = null;
    } else if (action === 'publish') {
      record.is_hidden = false; record.moderation_status = 'published'; record.deleted_at = null;
    } else {
      record.is_hidden = true; record.moderation_status = 'held';
      record.deleted_at = new Date().toISOString();
    }
    return sendJson(res, 200, {ok: true});
  }

  if (action === 'export') {
    const record = comments.find((c) => c.id === body.id);
    if (!record) return sendJson(res, 404, {error: 'not_found'});
    const exported = exportRecord(record);
    if (body.format === 'csv') {
      const keys = Object.keys(exported);
      const csv = `\uFEFF${keys.map(csvCell).join(',')}\r\n${keys.map((k) => csvCell(exported[k])).join(',')}\r\n`;
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="comment-${record.id}.csv"`,
      });
      return res.end(csv);
    }
    return sendJson(res, 200, {record: exported});
  }

  if (action === 'enrich') {
    const record=comments.find(c=>c.id===body.id);
    if(!record)return sendJson(res,404,{error:'not_found'});
    return sendJson(res,200,{enrichment:record.enrichment||{status:'skipped',reason:'fixture_only'}});
  }
  if (action === 'watchlist') return sendJson(res, 200, {watchlist});

  if (action === 'save_watchlist') {
    const problem = validateWatch(body.watch || {});
    if (problem) return sendJson(res, 400, {error: 'invalid'});
    const watch = normalizeWatch(body.watch);
    const existing = watchlist.find((w) => w.type === watch.type && w.value === watch.value);
    if (existing) {
      existing.reason = watch.reason;
      existing.is_active = watch.is_active;
    } else {
      watchlist = [{
        id: uuid(9200 + watchlist.length), ...watch, created_at: new Date().toISOString(),
      }, ...watchlist];
    }
    return sendJson(res, 200, {ok: true});
  }

  return sendJson(res, 400, {error: 'invalid'});
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/comment-admin') {
      if (req.method !== 'POST') return sendJson(res, 405, {error: 'method'});
      return await handleApi(req, res);
    }
    const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
    const filePath = normalize(join(root, pathname));
    if (!filePath.startsWith(root)) {
      res.writeHead(403); return res.end('Forbidden');
    }
    const content = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'",
    });
    return res.end(content);
  } catch {
    res.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'});
    return res.end('Not found');
  }
});

const port = Number(process.env.PORT || 4173);
server.listen(port, '127.0.0.1', () => {
  console.log(`Preview audit ucapan (fixture): http://127.0.0.1:${port}/`);
  console.log('Login fixture: admin-fixture / fixture');
});
