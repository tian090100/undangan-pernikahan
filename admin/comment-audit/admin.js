import {createAdminClient, nextCursor, formatWib} from './admin-client.mjs';
import {
  FILTERS, WATCH_TYPES, displayStatus, statusLabel, matchReasons, isWatchlistHit,
  text, formatUtc, shortId, enrichmentLabel, errorMessage, validateWatch,
  normalizeWatch, pageState,
} from './helpers.mjs';

const PAGE_SIZE = 100;
const api = createAdminClient();
let sessionEpoch = 0, listRequest = 0, watchRequest = 0;
const enrichmentPending = new Map();

const state = {
  loggedIn: false,
  expiresIn: null,
  status: 'all',
  hits: false,
  comments: [],
  cursor: null,
  hasMore: false,
  loadingList: false,
  selectedId: null,
  watchlist: [],
  loadingWatch: false,
  busyAction: false,
};

const $ = (id) => document.getElementById(id);
const els = {
  loginView: $('login-view'), adminView: $('admin-view'),
  loginForm: $('login-form'), loginUsername: $('login-username'),
  loginPassword: $('login-password'), loginError: $('login-error'),
  loginSubmit: $('login-submit'), sessionNote: $('session-note'),
  refreshBtn: $('refresh-btn'), logoutBtn: $('logout-btn'),
  tabComments: $('tab-comments'), tabWatchlist: $('tab-watchlist'),
  commentsPanel: $('comments-panel'), watchlistPanel: $('watchlist-panel'),
  filterGroup: $('filter-group'), hitsToggle: $('hits-toggle'),
  listSummary: $('list-summary'), listAlert: $('list-alert'),
  listAlertText: $('list-alert-text'), listRetry: $('list-retry'),
  commentList: $('comment-list'), listEmpty: $('list-empty'),
  loadMoreBtn: $('load-more-btn'), paginationNote: $('pagination-note'),
  watchForm: $('watch-form'), watchType: $('watch-type'), watchHint: $('watch-hint'),
  watchValue: $('watch-value'), watchReason: $('watch-reason'),
  watchActive: $('watch-active'), watchError: $('watch-error'),
  watchSubmit: $('watch-submit'), watchReset: $('watch-reset'),
  watchAlert: $('watch-alert'), watchAlertText: $('watch-alert-text'),
  watchRetry: $('watch-retry'), watchList: $('watch-list'), watchEmpty: $('watch-empty'),
  drawerBackdrop: $('drawer-backdrop'), drawer: $('detail-drawer'),
  detailBody: $('detail-body'), detailClose: $('detail-close'),
  confirmBackdrop: $('confirm-backdrop'), confirmTitle: $('confirm-title'),
  confirmText: $('confirm-text'), confirmCancel: $('confirm-cancel'),
  confirmOk: $('confirm-ok'), toast: $('toast'),
};

// All record data is rendered through textContent / createElement only.
function el(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined && content !== null) node.textContent = String(content);
  return node;
}

function badge(label, kind) {
  return el('span', `badge badge-${kind}`, label);
}

let toastTimer = null;
function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 3600);
}

function showAlert(box, textNode, message) {
  textNode.textContent = message;
  box.hidden = false;
}
function hideAlert(box) { box.hidden = true; }

/* ---------------- Session ---------------- */

function showLogin(message = '') {
  sessionEpoch += 1;
  listRequest += 1;
  watchRequest += 1;
  state.loadingList = false;
  state.loadingWatch = false;
  state.hasMore = false;
  state.busyAction = false;
  resolveConfirm(false);
  els.watchValue.value = '';
  els.watchReason.value = '';
  els.toast.hidden = true;
  state.loggedIn = false;
  state.comments = [];
  state.watchlist = [];
  state.cursor = null;
  state.selectedId = null;
  closeDetail();
  els.commentList.replaceChildren();
  els.watchList.replaceChildren();
  els.listSummary.textContent = '';
  els.paginationNote.textContent = '';
  els.adminView.hidden = true;
  els.loginView.hidden = false;
  els.loginPassword.value = '';
  if (message) {
    els.loginError.textContent = message;
    els.loginError.hidden = false;
  } else {
    els.loginError.hidden = true;
  }
  els.loginUsername.focus();
}

function showAdmin() {
  sessionEpoch += 1;
  state.loggedIn = true;
  els.loginView.hidden = true;
  els.adminView.hidden = false;
  selectTab('comments');
  els.sessionNote.textContent = state.expiresIn
    ? `Sesi berlaku ±${Math.round(state.expiresIn / 3600)} jam`
    : '';
}

// Returns true when the error ended the session and was handled here.
function handleSessionError(error) {
  if (error?.status === 401) {
    api.clearSession();
    showLogin(errorMessage(error));
    return true;
  }
  return false;
}

els.loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const username = els.loginUsername.value.trim();
  const password = els.loginPassword.value;
  els.loginError.hidden = true;
  if (!username || !password) {
    els.loginError.textContent = 'Username dan password wajib diisi.';
    els.loginError.hidden = false;
    return;
  }
  els.loginSubmit.disabled = true;
  els.loginSubmit.textContent = 'Memeriksa…';
  try {
    const result = await api.login(username, password);
    state.expiresIn = result.expires_in ?? null;
    els.loginPassword.value = '';
    showAdmin();
    await loadComments({reset: true});
  } catch (error) {
    els.loginPassword.value = '';
    els.loginError.textContent = errorMessage(error);
    els.loginError.hidden = false;
  } finally {
    els.loginSubmit.disabled = false;
    els.loginSubmit.textContent = 'Masuk';
  }
});

els.logoutBtn.addEventListener('click', async () => {
  els.logoutBtn.disabled = true;
  const pending = api.logout();
  showLogin();
  try {
    await pending;
  } catch {
    // Local session is cleared by the adapter either way; server session may
    // remain until expiry when the network failed (see API.md).
  } finally {
    els.logoutBtn.disabled = false;
  }
});

els.refreshBtn.addEventListener('click', () => {
  if (!els.watchlistPanel.hidden) loadWatchlist();
  else loadComments({reset: true});
});

/* ---------------- Tabs ---------------- */

function selectTab(which) {
  const comments = which === 'comments';
  els.commentsPanel.hidden = !comments;
  els.watchlistPanel.hidden = comments;
  els.tabComments.classList.toggle('is-active', comments);
  els.tabWatchlist.classList.toggle('is-active', !comments);
  els.tabComments.setAttribute('aria-pressed', String(comments));
  els.tabWatchlist.setAttribute('aria-pressed', String(!comments));
  if (!comments && state.watchlist.length === 0) loadWatchlist();
}
els.tabComments.addEventListener('click', () => selectTab('comments'));
els.tabWatchlist.addEventListener('click', () => selectTab('watchlist'));

/* ---------------- Comment list ---------------- */

function buildFilters() {
  els.filterGroup.replaceChildren();
  for (const filter of FILTERS) {
    const button = el('button', filter.value === state.status ? 'is-active' : '', filter.label);
    button.type = 'button';
    button.dataset.status = filter.value;
    button.setAttribute('aria-pressed', String(filter.value === state.status));
    button.addEventListener('click', () => {
      if (state.status === filter.value) return;
      state.status = filter.value;
      buildFilters();
      loadComments({reset: true});
    });
    els.filterGroup.append(button);
  }
}

els.hitsToggle.addEventListener('change', () => {
  state.hits = els.hitsToggle.checked === true;
  loadComments({reset: true});
});

els.listRetry.addEventListener('click', () => loadComments({reset: state.comments.length === 0}));
els.loadMoreBtn.addEventListener('click', () => loadComments({reset: false}));

async function loadComments({reset}) {
  if (!state.loggedIn || (state.loadingList && !reset)) return;
  const request = ++listRequest;
  const epoch = sessionEpoch;
  const current = () => request === listRequest && epoch === sessionEpoch && state.loggedIn;
  state.loadingList = true;
  hideAlert(els.listAlert);
  if (reset) {
    state.comments = [];
    state.cursor = null;
    state.hasMore = false;
    renderComments();
    els.listSummary.textContent = 'Memuat ucapan…';
  }
  els.loadMoreBtn.disabled = true;
  els.loadMoreBtn.textContent = 'Memuat…';
  try {
    const page = await api.list({
      status: state.status,
      hits: state.hits,
      before: reset ? null : state.cursor,
    });
    if (!current()) return;
    const incoming = Array.isArray(page.comments) ? page.comments : [];
    const seen = new Set(state.comments.map((c) => c.id));
    state.comments = [...state.comments, ...incoming.filter((c) => !seen.has(c.id))];
    state.cursor = nextCursor(incoming) || state.cursor;
    state.hasMore = pageState(incoming.length, PAGE_SIZE).hasMore;
    renderComments();
  } catch (error) {
    if (!current()) return;
    if (!handleSessionError(error)) {
      showAlert(els.listAlert, els.listAlertText, errorMessage(error));
      renderComments();
    }
  } finally {
    if (!current()) return;
    state.loadingList = false;
    els.loadMoreBtn.disabled = false;
    els.loadMoreBtn.textContent = 'Muat 100 berikutnya';
    renderPagination();
    renderComments();
  }
}

function renderPagination() {
  els.loadMoreBtn.hidden = !state.hasMore;
  if (state.loadingList) {
    els.paginationNote.textContent = '';
  } else if (state.hasMore) {
    els.paginationNote.textContent = `${state.comments.length} ucapan dimuat. Masih mungkin ada halaman berikutnya.`;
  } else if (state.comments.length > 0) {
    els.paginationNote.textContent = `Selesai — ${state.comments.length} ucapan dimuat untuk filter ini.`;
  } else {
    els.paginationNote.textContent = '';
  }
}

function renderComments() {
  els.commentList.replaceChildren();
  const filterLabel = FILTERS.find((f) => f.value === state.status)?.label || 'Semua';
  els.listSummary.textContent = state.loadingList && state.comments.length === 0
    ? 'Memuat ucapan…'
    : `Filter ${filterLabel}${state.hits ? ' · watchlist hits' : ''} — ${state.comments.length} ucapan dimuat`;
  els.listEmpty.hidden = state.comments.length !== 0 || state.loadingList;

  for (const record of state.comments) {
    els.commentList.append(commentCard(record));
  }
  renderPagination();
}

function commentCard(record) {
  const status = displayStatus(record);
  const card = el('article', 'comment-card card');
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `Lihat detail ucapan dari ${text(record.name, 'tanpa nama')}`);
  card.addEventListener('click', () => openDetail(record.id));
  card.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openDetail(record.id);
    }
  });

  const head = el('div', 'comment-head');
  head.append(el('span', 'comment-name', text(record.name, 'Tanpa nama')));
  head.append(badge(statusLabel(status), status));
  if (isWatchlistHit(record)) head.append(badge('Watchlist hit', 'hit'));
  if (record.evidence_preserved) head.append(badge('Bukti diamankan', 'evidence'));
  head.append(el('span', 'comment-time', formatWib(record.created_at)));
  card.append(head);

  card.append(el('p', 'comment-message', text(record.message, '(isi kosong)')));

  const meta = el('div', 'comment-meta');
  meta.append(el('span', '', text(record.attendance, 'Kehadiran —')));
  if (record.guests !== null && record.guests !== undefined) {
    meta.append(el('span', '', `${record.guests} tamu`));
  }
  meta.append(el('span', 'mono', record.ip_address ? `IP ${record.ip_address}` : 'IP —'));
  meta.append(el('span', '', enrichmentLabel(record.enrichment)));
  if (record.guest_label) meta.append(el('span', '', `Label tamu: ${record.guest_label}`));
  card.append(meta);
  return card;
}

/* ---------------- Detail drawer ---------------- */

function selectedRecord() {
  return state.comments.find((c) => c.id === state.selectedId) || null;
}

function openDetail(id) {
  state.selectedId = id;
  renderDetail();
  els.drawerBackdrop.hidden = false;
  els.drawer.hidden = false;
  els.detailClose.focus();
  loadEnrichment(id);
}

async function loadEnrichment(id) {
  const record=state.comments.find(c=>c.id===id);
  if(!record?.ip_address||record.enrichment?.status==='done'||enrichmentPending.get(id)===sessionEpoch)return;
  const epoch=sessionEpoch;
  enrichmentPending.set(id,epoch);
  if(state.selectedId===id)renderDetail();
  try{
    const result=await api.enrich(id);
    if(epoch!==sessionEpoch)return;
    const current=state.comments.find(c=>c.id===id);
    if(current)current.enrichment=result.enrichment;
    renderComments();
    if(state.selectedId===id)renderDetail();
  }catch(error){
    if(epoch===sessionEpoch&&!handleSessionError(error))toast('Perkiraan lokasi belum tersedia. '+errorMessage(error));
  }finally{
    if(enrichmentPending.get(id)===epoch)enrichmentPending.delete(id);
    if(epoch===sessionEpoch&&state.selectedId===id)renderDetail();
  }
}

function closeDetail() {
  state.selectedId = null;
  els.drawerBackdrop.hidden = true;
  els.drawer.hidden = true;
  els.detailBody.replaceChildren();
}

els.detailClose.addEventListener('click', closeDetail);
els.drawerBackdrop.addEventListener('click', closeDetail);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!els.confirmBackdrop.hidden) resolveConfirm(false);
    else if (!els.drawer.hidden) closeDetail();
  }
});

function metaRow(grid, label, value, mono = false) {
  grid.append(el('dt', '', label));
  const dd = el('dd', mono ? 'mono' : '', text(value));
  grid.append(dd);
  return dd;
}

function objectText(value) {
  if (!value || typeof value !== 'object') return null;
  const parts = Object.entries(value)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
  return parts.length ? parts.join('\n') : null;
}

function renderDetail() {
  const record = selectedRecord();
  els.detailBody.replaceChildren();
  if (!record) {
    els.detailBody.append(el('p', 'muted', 'Ucapan tidak lagi ada di daftar filter ini.'));
    return;
  }
  const status = displayStatus(record);

  const head = el('div', 'comment-head');
  head.append(el('span', 'comment-name', text(record.name, 'Tanpa nama')));
  head.append(badge(statusLabel(status), status));
  if (isWatchlistHit(record)) head.append(badge('Watchlist hit', 'hit'));
  if (record.evidence_preserved) head.append(badge('Bukti diamankan', 'evidence'));
  els.detailBody.append(head);

  els.detailBody.append(el('div', 'detail-message', text(record.message, '(isi kosong)')));

  // Moderation + export actions
  const actions = el('div', 'detail-actions');
  if (status === 'published') {
    actions.append(actionButton('Hide (tahan)', () => moderate('hold', record)));
  }
  if (status !== 'published') {
    actions.append(actionButton('Publish', () => moderate('publish', record), 'btn-primary'));
  }
  if (status !== 'deleted') {
    actions.append(actionButton('Soft-delete', () => moderate('delete', record), 'btn-danger'));
  }
  actions.append(actionButton('Export JSON', () => exportEvidence(record, 'json')));
  actions.append(actionButton('Export CSV', () => exportEvidence(record, 'csv')));
  els.detailBody.append(actions);
  els.detailBody.append(el('p', 'hint',
    'Hide dan soft-delete mempertahankan bukti. Publish membuat ucapan tampil publik lagi, termasuk yang sebelumnya soft-deleted.'));

  const reasons = matchReasons(record);
  if (reasons.length) {
    els.detailBody.append(el('h3', 'section-title', 'Alasan watchlist'));
    const list = el('div', 'match-list');
    for (const reason of reasons) {
      const item = el('div', 'match-item');
      item.append(el('strong', '', `${text(reason.type)}: ${text(reason.value)}`));
      if (reason.reason) item.append(el('p', '', reason.reason));
      list.append(item);
    }
    els.detailBody.append(list);
  }

  els.detailBody.append(el('h3', 'section-title', 'Metadata audit'));
  const grid = el('dl', 'meta-grid');
  metaRow(grid, 'ID ucapan', record.id, true);
  metaRow(grid, 'Undangan', record.invitation_id);
  metaRow(grid, 'Waktu komentar (WIB)', formatWib(record.created_at));
  metaRow(grid, 'Waktu komentar (UTC)', formatUtc(record.created_at));
  metaRow(grid, 'Diterima server (WIB)', record.received_at ? formatWib(record.received_at) : null);
  metaRow(grid, 'Diterima server (UTC)', record.received_at ? formatUtc(record.received_at) : null);
  metaRow(grid, 'Dihapus (soft-delete)', record.deleted_at ? formatWib(record.deleted_at) : null);
  metaRow(grid, 'Kehadiran', record.attendance);
  metaRow(grid, 'Jumlah tamu', record.guests);
  metaRow(grid, 'IP address', record.ip_address, true);
  metaRow(grid, 'Sumber IP', record.ip_source, true);
  metaRow(grid, 'Source port', record.source_port ?? record.source_port_status);
  if(record.gps?.consent===true){
    metaRow(grid,'GPS dibagikan tamu',`${record.gps.latitude}, ${record.gps.longitude}`,true);
    metaRow(grid,'Akurasi GPS',`±${record.gps.accuracy_m} meter (perkiraan browser)`);
    metaRow(grid,'Waktu GPS',formatWib(record.gps.captured_at));
    metaRow(grid,'Persetujuan GPS',`${record.gps.notice_version} · ${record.gps.purpose}`);
  }else metaRow(grid,'GPS dibagikan tamu','Tidak dibagikan');
  metaRow(grid, 'ISP / ASN / kota', enrichmentLabel(record.enrichment));
  if(enrichmentPending.has(record.id))metaRow(grid,'Lookup IP','Memuat perkiraan kota dan operator…');
  const enr = record.enrichment;
  if (enr && typeof enr === 'object') {
    metaRow(grid, 'Enrichment', objectText({
      status: enr.status, provider: enr.provider, snapshot_at: enr.snapshot_at,
      asn: enr.asn ? `AS${enr.asn}` : null, isp: enr.isp, city: enr.city,
      country: enr.country,
      vpn: enr.vpn === null || enr.vpn === undefined ? null : String(enr.vpn),
      proxy: enr.proxy === null || enr.proxy === undefined ? null : String(enr.proxy),
    }));
  }
  metaRow(grid, 'User-agent', record.user_agent);
  metaRow(grid, 'Client hints', objectText(record.client_hints));
  metaRow(grid, 'Bahasa (Accept-Language)', record.accept_language);
  metaRow(grid, 'Timezone perangkat', record.fingerprint_summary?.timezone);
  metaRow(grid, 'Visitor ID', record.visitor_id, true);
  metaRow(grid, 'Session ID', record.session_id, true);
  metaRow(grid, 'Browser ID', record.browser_id, true);
  metaRow(grid, 'Fingerprint', record.fingerprint_hash, true);
  metaRow(grid, 'Ringkasan fingerprint', objectText(record.fingerprint_summary));
  metaRow(grid, 'URL undangan', record.page_url);
  metaRow(grid, 'Referer', record.referer_path);
  metaRow(grid, 'Label tamu pada link', record.guest_label);
  metaRow(grid, 'Request ID', record.request_id, true);
  metaRow(grid, 'Status alert', record.alert_status);
  metaRow(grid, 'Bukti diamankan', record.evidence_preserved);
  els.detailBody.append(grid);
  els.detailBody.append(el('p', 'fineprint',
    'Metadata kosong (—) berarti ucapan lama tanpa audit atau data sudah melewati masa retensi. IP dan fingerprint hanya petunjuk korelasi; kota adalah perkiraan dari database IP. GPS hanya ada jika tamu membagikannya, dapat tidak akurat atau dimanipulasi, dan bukan bukti identitas.'));
}

function actionButton(label, onClick, kind = '') {
  const button = el('button', `btn ${kind}`.trim(), label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

/* ---------------- Confirm modal ---------------- */

let confirmResolver = null;
function askConfirm(title, message, okLabel = 'Ya, lanjutkan', danger = false) {
  els.confirmTitle.textContent = title;
  els.confirmText.textContent = message;
  els.confirmOk.textContent = okLabel;
  els.confirmOk.className = danger ? 'btn btn-danger' : 'btn btn-primary';
  els.confirmBackdrop.hidden = false;
  els.confirmOk.focus();
  return new Promise((resolve) => { confirmResolver = resolve; });
}
function resolveConfirm(value) {
  els.confirmBackdrop.hidden = true;
  const resolve = confirmResolver;
  confirmResolver = null;
  if (resolve) resolve(value);
}
els.confirmCancel.addEventListener('click', () => resolveConfirm(false));
els.confirmOk.addEventListener('click', () => resolveConfirm(true));

/* ---------------- Moderation + export ---------------- */

async function moderate(action, record) {
  if (state.busyAction) return;
  state.busyAction = true;
  const epoch = sessionEpoch;
  const status = displayStatus(record);
  if (action === 'publish') {
    const ok = await askConfirm(
      'Publish ucapan ini?',
      status === 'deleted'
        ? 'Ucapan ini sebelumnya soft-deleted. Publish akan memulihkannya dan membuatnya tampil publik lagi di undangan. Lanjutkan?'
        : 'Ucapan ini akan tampil publik lagi di undangan. Lanjutkan?',
      'Ya, publish',
    );
    if (!ok || epoch !== sessionEpoch) { if (epoch === sessionEpoch) state.busyAction = false; return; }
  }
  if (action === 'delete') {
    const ok = await askConfirm(
      'Soft-delete ucapan ini?',
      'Ucapan akan disembunyikan dari publik, tetapi isi dan metadata audit tetap disimpan sebagai bukti. Tidak ada hapus permanen.',
      'Ya, soft-delete',
      true,
    );
    if (!ok || epoch !== sessionEpoch) { if (epoch === sessionEpoch) state.busyAction = false; return; }
  }
  try {
    if (action === 'hold') await api.hold(record.id);
    else if (action === 'publish') await api.publish(record.id);
    else await api.softDelete(record.id);
    if (epoch !== sessionEpoch) return;
    toast({hold: 'Ucapan ditahan (held).', publish: 'Ucapan dipublish.', delete: 'Ucapan di-soft-delete.'}[action]);
    await loadComments({reset: true});
    if (epoch !== sessionEpoch) return;
    if (selectedRecord()) renderDetail();
    else closeDetail();
  } catch (error) {
    if (epoch !== sessionEpoch) return;
    if (!handleSessionError(error)) {
      // Uncertain network outcome: do not auto-retry a mutation; reload first.
      toast(`${errorMessage(error)} Daftar dimuat ulang untuk memeriksa status terbaru.`);
      await loadComments({reset: true});
      if (selectedRecord()) renderDetail();
    }
  } finally {
    if (epoch === sessionEpoch) state.busyAction = false;
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportEvidence(record, format) {
  if (state.busyAction) return;
  state.busyAction = true;
  const epoch = sessionEpoch;
  try {
    if (format === 'json') {
      const exported = await api.exportJson(record.id);
      if (epoch !== sessionEpoch) return;
      downloadBlob(
        new Blob([JSON.stringify(exported, null, 2)], {type: 'application/json'}),
        `comment-${record.id}.json`,
      );
    } else {
      const blob = await api.exportCsv(record.id);
      if (epoch !== sessionEpoch) return;
      downloadBlob(blob, `comment-${record.id}.csv`);
    }
    toast(`Bukti ${format.toUpperCase()} diunduh.`);
  } catch (error) {
    if (epoch !== sessionEpoch) return;
    if (!handleSessionError(error)) toast(errorMessage(error));
  } finally {
    if (epoch === sessionEpoch) state.busyAction = false;
  }
}

/* ---------------- Watchlist ---------------- */

function buildWatchTypes() {
  els.watchType.replaceChildren();
  for (const type of WATCH_TYPES) {
    const option = el('option', '', type.label);
    option.value = type.value;
    els.watchType.append(option);
  }
  updateWatchHint();
}

function updateWatchHint() {
  const type = WATCH_TYPES.find((t) => t.value === els.watchType.value);
  els.watchHint.textContent = type ? type.hint : '';
}
els.watchType.addEventListener('change', updateWatchHint);

function resetWatchForm() {
  if (typeof els.watchForm.reset === 'function') els.watchForm.reset();
  els.watchValue.value = '';
  els.watchReason.value = '';
  els.watchActive.checked = true;
  els.watchError.hidden = true;
  updateWatchHint();
}
els.watchReset.addEventListener('click', resetWatchForm);
els.watchRetry.addEventListener('click', loadWatchlist);

async function loadWatchlist() {
  if (!state.loggedIn) return;
  const request = ++watchRequest;
  const epoch = sessionEpoch;
  const current = () => request === watchRequest && epoch === sessionEpoch && state.loggedIn;
  state.loadingWatch = true;
  hideAlert(els.watchAlert);
  els.watchList.replaceChildren(el('p', 'muted', 'Memuat watchlist…'));
  els.watchEmpty.hidden = true;
  try {
    const result = await api.watchlist();
    if (!current()) return;
    state.watchlist = Array.isArray(result.watchlist) ? result.watchlist : [];
    renderWatchlist();
  } catch (error) {
    if (!current()) return;
    if (!handleSessionError(error)) {
      showAlert(els.watchAlert, els.watchAlertText, errorMessage(error));
      els.watchList.replaceChildren();
    }
  } finally {
    if (current()) state.loadingWatch = false;
  }
}

function renderWatchlist() {
  els.watchList.replaceChildren();
  els.watchEmpty.hidden = state.watchlist.length !== 0;
  for (const entry of state.watchlist) {
    const card = el('article', `watch-card card${entry.is_active ? '' : ' is-inactive'}`);
    const head = el('div', 'watch-head');
    head.append(badge(WATCH_TYPES.find((t) => t.value === entry.type)?.label || text(entry.type), 'type'));
    head.append(el('span', 'watch-value mono', text(entry.value)));
    head.append(badge(entry.is_active ? 'Aktif' : 'Nonaktif', entry.is_active ? 'active' : 'inactive'));
    card.append(head);
    if (entry.reason) card.append(el('p', '', entry.reason));
    card.append(el('p', 'muted', `Dibuat ${formatWib(entry.created_at)} · ID ${shortId(entry.id)}`));

    const actions = el('div', 'watch-actions');
    actions.append(actionButton('Isi ke form', () => {
      els.watchType.value = entry.type;
      els.watchValue.value = entry.value ?? '';
      els.watchReason.value = entry.reason ?? '';
      els.watchActive.checked = entry.is_active === true;
      updateWatchHint();
      els.watchValue.focus();
      window.scrollTo({top: 0, behavior: 'smooth'});
    }, 'btn-small'));
    actions.append(actionButton(
      entry.is_active ? 'Nonaktifkan' : 'Aktifkan',
      () => toggleWatch(entry),
      'btn-small',
    ));
    card.append(actions);
    els.watchList.append(card);
  }
}

async function saveWatch(watch) {
  const problem = validateWatch(watch);
  if (problem) throw new Error(problem);
  await api.saveWatchlist(normalizeWatch(watch));
}

async function toggleWatch(entry) {
  if (state.busyAction) return;
  state.busyAction = true;
  const epoch = sessionEpoch;
  try {
    await saveWatch({...entry, is_active: !entry.is_active});
    if (epoch !== sessionEpoch) return;
    toast(entry.is_active ? 'Entri watchlist dinonaktifkan.' : 'Entri watchlist diaktifkan.');
    await loadWatchlist();
  } catch (error) {
    if (epoch !== sessionEpoch) return;
    if (!handleSessionError(error)) toast(errorMessage(error, error.message));
  } finally {
    if (epoch === sessionEpoch) state.busyAction = false;
  }
}

els.watchForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.loggedIn || state.busyAction) return;
  const epoch = sessionEpoch;
  const watch = {
    type: els.watchType.value,
    value: els.watchValue.value,
    reason: els.watchReason.value,
    is_active: els.watchActive.checked === true,
  };
  const problem = validateWatch(watch);
  els.watchError.hidden = true;
  if (problem) {
    els.watchError.textContent = problem;
    els.watchError.hidden = false;
    return;
  }
  els.watchSubmit.disabled = true;
  state.busyAction = true;
  els.watchSubmit.textContent = 'Menyimpan…';
  try {
    await saveWatch(watch);
    if (epoch !== sessionEpoch) return;
    toast('Watchlist disimpan. Entri yang sama diperbarui, bukan diduplikasi.');
    resetWatchForm();
    await loadWatchlist();
  } catch (error) {
    if (epoch !== sessionEpoch) return;
    if (!handleSessionError(error)) {
      els.watchError.textContent = errorMessage(error, error.message);
      els.watchError.hidden = false;
    }
  } finally {
    if (epoch === sessionEpoch) state.busyAction = false;
    els.watchSubmit.disabled = false;
    els.watchSubmit.textContent = 'Simpan watchlist';
  }
});

/* ---------------- Init ---------------- */

buildFilters();
buildWatchTypes();
showLogin();
