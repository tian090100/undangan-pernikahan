const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist-production');
const manifest = require('../production-pages.json');
function list(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? list(path.join(dir, e.name), prefix + e.name + '/') : [prefix + e.name]);
}
const output = list(out);
test('Lizwan Naomi share metadata and photo are available without JavaScript', () => {
  const html = fs.readFileSync(path.join(out, 'wedding/lizwan-naomi/index.html'), 'utf8');
  for (const property of ['og:title','og:description','og:url','og:image','og:image:alt']) {
    assert.equal((html.match(new RegExp(`property="${property}"`, 'g')) || []).length, 1, property);
  }
  const url = new URL(html.match(/property="og:image" content="([^"]+)"/)[1]);
  assert.equal(url.origin, 'https://www.daprita.web.id');
  assert(fs.existsSync(path.join(out, url.pathname.slice(1))));
  assert(fs.statSync(path.join(out, url.pathname.slice(1))).size < 300000);
});
test('Only the approved public HTML entry points are published', () => {
  assert.deepEqual(output.filter(f => f.endsWith('.html')).sort(), [...manifest.pages].sort());
});
test('No drafts, archives, customer documents or removed gallery photos are published', () => {
  assert(!output.some(f => /^(draft-klien|clients|outputs|templates|promosi-|dokumen-klien|figma-workspace|integrations|api)/.test(f)&&!f.startsWith('draft-klien/rexy-indah-reference/')&&!/^draft-klien\/rexy-sihombing\/assets\/[a-z0-9-]+\.(?:png|jpe?g|webp)$/i.test(f)));
  assert(!output.some(f => /\.(?:sql|md|zip|cjs|ps1|test\.mjs)$/.test(f)));
  assert(!output.some(f => /gallery-original-0[12]/.test(f)));
});
test('Every copied asset is byte identical to its source', () => {
  for (const file of output) assert(fs.readFileSync(path.join(out, file)).equals(fs.readFileSync(path.join(root, file))), file);
});
test('Online RSVP and customer music scripts are retained unchanged', () => {
  for (const f of ['wedding/dani-rosi/wishes-online.js','wedding/lizwan-naomi/rsvp-online.js','wedding/tanjung-yuli/script.js','wedding/dani-rosi/audio/pinillit-ni-tondi-jun-munthe.mp3','wedding/tanjung-yuli/audio/kita-satu.mp3']) assert(output.includes(f), f);
});
test('All four selected Tanjung Yuli gallery photos are retained', () => {
  for (const f of ['gallery-added-2026-10-09-01.jpg','gallery-added-2026-10-09-02.jpg','gallery-added-2026-10-12-03.jpg','gallery-new-2026-10-01.jpeg']) assert(output.includes('wedding/tanjung-yuli/photos/' + f));
});
