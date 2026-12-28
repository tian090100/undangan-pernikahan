// Pure helpers for the comment-audit admin. No DOM, no storage, no network.

export const FILTERS = [
  {value: 'all', label: 'Semua'},
  {value: 'published', label: 'Published'},
  {value: 'held', label: 'Held'},
  {value: 'deleted', label: 'Deleted'},
];

export const WATCH_TYPES = [
  {value: 'ip', label: 'IP address', hint: 'Contoh: 192.0.2.10 (tanpa /prefix)'},
  {value: 'cidr', label: 'CIDR', hint: 'Network canonical, contoh: 192.0.2.0/24'},
  {value: 'fingerprint', label: 'Fingerprint', hint: '64 karakter hex huruf kecil'},
  {value: 'visitor', label: 'Visitor ID', hint: 'Format UUID'},
  {value: 'keyword', label: 'Keyword', hint: 'Dicocokkan ke isi ucapan, tidak peka huruf besar/kecil'},
];

export function displayStatus(record) {
  if (!record) return 'held';
  if (record.deleted_at) return 'deleted';
  return record.moderation_status === 'published' ? 'published' : 'held';
}

export function statusLabel(status) {
  return {published: 'Published', held: 'Held', deleted: 'Deleted'}[status] || 'Held';
}

export function matchReasons(record) {
  return Array.isArray(record?.match_reasons) ? record.match_reasons : [];
}

export function isWatchlistHit(record) {
  return matchReasons(record).length > 0;
}

export function text(value, fallback = '—') {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';
  return String(value);
}

export function formatUtc(value) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return '—';
  return `${new Date(value).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC')}`;
}

export function shortId(value, length = 8) {
  if (!value) return '—';
  const s = String(value);
  return s.length > length ? `${s.slice(0, length)}…` : s;
}

export function enrichmentLabel(enrichment) {
  if (!enrichment) return 'Belum ada enrichment';
  const status = enrichment.status || 'pending';
  if (status === 'done') {
    const parts = [enrichment.isp, enrichment.asn ? `AS${enrichment.asn}` : null,
      enrichment.city, enrichment.country].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Enrichment selesai, detail kosong';
  }
  return {pending: 'Enrichment menunggu', failed: 'Enrichment gagal', skipped: 'Enrichment dilewati'}[status]
    || `Enrichment: ${status}`;
}

export function errorMessage(error, context = '') {
  const status = error?.status;
  if (status === 401) return 'Sesi berakhir atau login tidak valid. Silakan login kembali.';
  if (status === 403) return 'Akun tidak memiliki izin audit komentar, atau origin ditolak server.';
  if (status === 429) return 'Login terkunci sementara. Tunggu sebentar lalu coba lagi secara manual.';
  if (status === 404) return 'Record tidak ditemukan. Muat ulang daftar untuk melihat data terbaru.';
  if (status === 400) return 'Permintaan tidak valid. Periksa kembali isian, lalu muat ulang daftar.';
  if (status === 503) return 'Layanan audit sedang tidak tersedia. Coba lagi secara manual.';
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message || '')) {
    return 'Koneksi jaringan gagal. Periksa koneksi lalu coba lagi.';
  }
  return context || 'Terjadi kesalahan. Coba lagi secara manual.';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINGERPRINT_RE = /^[0-9a-f]{64}$/;

export function isIpv4(value) {
  const parts = String(value).split('.');
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255
    && !(p.length > 1 && p.startsWith('0')));
}

export function isIp(value) {
  const v = String(value).trim();
  if (isIpv4(v)) return true;
  // Conservative IPv6 check: hex groups and colons, no zone id, no prefix.
  if (!v.includes(':') || v.includes('/') || v.includes('%')) return false;
  try {
    // URL parsing validates bracketed IPv6 hosts in Node and browsers.
    new URL(`http://[${v}]/`);
    return true;
  } catch {
    return false;
  }
}

export function isCanonicalCidr(value) {
  const match = /^([^/]+)\/(\d{1,3})$/.exec(String(value).trim());
  if (!match) return false;
  const [, network, prefixText] = match;
  const prefix = Number(prefixText);
  if (isIpv4(network)) {
    if (prefix < 0 || prefix > 32) return false;
    const hostBits = 32 - prefix;
    const addr = network.split('.').reduce((acc, p) => acc * 256 + Number(p), 0);
    return hostBits === 0 || addr % (2 ** hostBits) === 0;
  }
  if (isIp(network)) {
    if (prefix < 0 || prefix > 128) return false;
    const normalized = new URL(`http://[${network}]/`).hostname.slice(1, -1);
    const halves = normalized.split('::');
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
    const groups = halves.length === 1 ? left : [...left, ...Array(8-left.length-right.length).fill('0'), ...right];
    const address = groups.reduce((n, group) => (n << 16n) + BigInt('0x'+group), 0n);
    const hostMask = (1n << BigInt(128-prefix)) - 1n;
    return (address & hostMask) === 0n;
  }
  return false;
}

export function validateWatch(watch) {
  const type = watch?.type;
  const value = String(watch?.value ?? '').trim();
  const reason = String(watch?.reason ?? '');
  if (!WATCH_TYPES.some((t) => t.value === type)) return 'Jenis watchlist tidak valid.';
  if (!value) return 'Nilai watchlist wajib diisi.';
  if (value.length > 200) return 'Nilai watchlist maksimal 200 karakter.';
  if (reason.length > 500) return 'Alasan maksimal 500 karakter.';
  if (typeof watch?.is_active !== 'boolean') return 'Status aktif harus boolean.';
  if (type === 'ip' && !isIp(value)) return 'IP tidak valid. Isi IP tanpa /prefix, contoh 192.0.2.10.';
  if (type === 'cidr' && !isCanonicalCidr(value)) {
    return 'CIDR harus network canonical, contoh 192.0.2.0/24 (bukan 192.0.2.10/24).';
  }
  if (type === 'fingerprint' && !FINGERPRINT_RE.test(value)) {
    return 'Fingerprint harus 64 karakter hex huruf kecil.';
  }
  if (type === 'visitor' && !UUID_RE.test(value)) return 'Visitor ID harus format UUID.';
  return '';
}

export function normalizeWatch(watch) {
  return {
    type: watch.type,
    value: String(watch.value ?? '').trim(),
    reason: String(watch.reason ?? '').trim(),
    is_active: watch.is_active === true,
  };
}

// Pagination state: the backend has no total/has_more, so a full page (100)
// means "maybe more" and a short/empty page means the end.
export function pageState(receivedCount, pageSize = 100) {
  return {hasMore: receivedCount >= pageSize, ended: receivedCount < pageSize};
}
