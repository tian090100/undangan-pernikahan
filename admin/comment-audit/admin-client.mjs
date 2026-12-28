// Framework-independent adapter. No secrets, no storage, no automatic mutation retries.
export function createAdminClient({fetchImpl = globalThis.fetch} = {}) {
  let token = '';
  let generation = 0;
  async function call(action, fields = {}) {
    const started = generation;
    const response = await fetchImpl('/api/comment-admin', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({...fields, action, ...(token ? {token} : {})})
    });
    if (!response.ok) {
      if (response.status === 401 && started === generation) {token = ''; generation++;}
      const data = await response.json().catch(() => ({}));
      const error = new Error(data.error || 'unavailable');
      error.status = response.status;
      throw error;
    }
    return action === 'export' && fields.format === 'csv' ? response.blob() : response.json();
  }
  return {
    async login(username, password) {
      const started = ++generation;
      token = '';
      const result = await call('login', {username, password});
      if (started !== generation) throw new Error('session_changed');
      token = result.token;
      return {expires_in: result.expires_in}; // Never expose token to UI state/logging.
    },
    async logout() {
      const pending = call('logout');
      token = ''; generation++;
      await pending;
    },
    clearSession() {token = ''; generation++;},
    list({status = 'all', hits = false, before = null} = {}) {
      return call('list', {status, hits, before});
    },
    hold(id) {return call('hold', {id});},
    publish(id) {return call('publish', {id});},
    softDelete(id) {return call('delete', {id});},
    enrich(id) {return call('enrich', {id});},
    watchlist() {return call('watchlist');},
    saveWatchlist(watch) {return call('save_watchlist', {watch});},
    async exportJson(id) {return (await call('export', {id, format: 'json'})).record;},
    exportCsv(id) {return call('export', {id, format: 'csv'});}
  };
}

export function nextCursor(comments) {
  const last = comments.at(-1);
  return last ? {id: last.id, created_at: last.created_at} : null;
}

export function formatWib(utc) {
  if (!utc || !Number.isFinite(new Date(utc).getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'long'
  }).format(new Date(utc));
}
