const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../natal/nature-2026');
const donor = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
const general = fs.readFileSync(path.join(base, 'umum/index.html'), 'utf8');
assert(!/769976205|Lena Susianti|qris-nature|payment\.js|support-title/.test(donor), 'Donor invitation must not contain payment details or payment scripts');
assert(general.includes('769976205') && general.includes('Lena Susianti Sitorus'), 'General invitation must contain the correct account');
assert(general.includes('https://www.daprita.web.id/natal/nature-2026/umum/'), 'General invitation needs its own canonical URL');
assert(general.includes('../invitation.js') && general.includes('../christmas-vibes.m4a'), 'General invitation must retain shared music and sharing behavior');
for (const relative of ['index.html','umum/index.html']) {
  const html = fs.readFileSync(path.join(base, relative), 'utf8');
  for (const [,ref] of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
    if (/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(ref)) continue;
    assert(fs.existsSync(path.resolve(base, path.dirname(relative), ref.split(/[?#]/)[0])), `Missing asset: ${relative} -> ${ref}`);
  }
}
console.log('Verified: donor/payment separation, account, metadata, shared music and all local assets.');
