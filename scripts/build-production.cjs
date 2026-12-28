// No dependencies. Only approved pages and their reachable assets are published.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist-production');
const config = JSON.parse(fs.readFileSync(path.join(root, 'production-pages.json'), 'utf8'));
const allowedPages = new Set(config.pages);
const files = new Set();
const errors = [];
const forbidden = /^(?:draft-klien|clients|outputs|promosi-[^/]+|dokumen-klien|figma-workspace|templates|integrations|api|\.git)(?:\/|$)/;
// This legacy customer invitation is already served under its historical base URL.
// Only reachable runtime assets and individually approved HTML shells are allowed.
function legacyRuntime(file) {
 return /^draft-klien\/rexy-sihombing\/assets\/[a-z0-9-]+\.(?:png|jpe?g|webp)$/i.test(file)||
  (file.startsWith('draft-klien/rexy-indah-reference/') &&
  /\.(?:html|css|js|mjs|json|ics|png|jpe?g|webp|svg|gif|ico|mp3|m4a|ogg|wav|mp4|webm|woff2?)$/i.test(file));
}
function resolveRef(source, ref) {
  if (ref.includes('${')) return; ref = ref.trim().replaceAll('&amp;', '&');
  if (!ref || /^(?:#|[a-z][a-z0-9+.-]*:|\/\/|\$\{)/i.test(ref)) return;
  const clean = decodeURIComponent(ref.split(/[?#]/)[0]);
  if (!clean || clean.startsWith('#')) return;
  if(source.endsWith('.html')){
   const html=fs.readFileSync(path.join(root,source),'utf8');
   const base=html.match(/<base\b[^>]*href\s*=\s*["']([^"']+)["']/i)?.[1];
   if(base){
    if(ref===base)return;
    if(/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(base))throw new Error('External base not supported: '+source);
    source=path.posix.join(path.posix.dirname(source),base,'__base__.html');
   }
  }
  const rel = path.posix.normalize(clean.startsWith('/') ? clean.slice(1) : path.posix.join(path.posix.dirname(source), clean));
  if (rel === '..' || rel.startsWith('../')) throw new Error(`Forbidden production reference: ${source} -> ${ref}`);
  let target = rel;
  const absolute = path.join(root, target);
  if (fs.existsSync(absolute) && fs.statSync(absolute).isDirectory()) target = path.posix.join(target, 'index.html');
  if(forbidden.test(target)&&!legacyRuntime(target))throw new Error(`Forbidden production reference: ${source} -> ${ref}`);
  if (target.endsWith('.html') && !allowedPages.has(target)) throw new Error(`Unapproved page: ${source} -> ${target}`);
  return target;
}
function refs(file, text) {
  const result = [];
  if (/\.html?$/.test(file)) {
    for (const m of text.matchAll(/\b(?:src|href|poster|data-src)\s*=\s*["']([^"']+)["']/gi)) result.push(m[1]);
    for (const m of text.matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/gi)) for (const item of m[1].split(',')) result.push(item.trim().split(/\s+/)[0]);
  }
  if (/\.(?:css|html)$/.test(file)) {
    for (const m of text.matchAll(/url\(\s*["']?([^\s)'"\n]+)["']?\s*\)/gi)) result.push(m[1]);
    for (const m of text.matchAll(/@import\s+["']([^"']+)["']/gi)) result.push(m[1]);
  }
  if (/\.(?:js|mjs)$/.test(file)) {
    for (const m of text.matchAll(/["'`]([^"'`\s]+\.(?:html|css|js|mjs|png|jpe?g|webp|svg|gif|ico|mp3|m4a|ogg|wav|mp4|webm|woff2?|json)(?:[?#][^"'`\s]*)?)["'`]/gi)) result.push(m[1]);
  }
  return result;
}
function visit(file) {
  if (files.has(file)) return;
  const absolute = path.join(root, file);
  if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) throw new Error(`Missing file: ${file}`);
  if (fs.lstatSync(absolute).isSymbolicLink()) throw new Error(`Symlink not allowed: ${file}`);
  files.add(file);
  if (/\.(html|css|js|mjs)$/.test(file)) for (const ref of refs(file, fs.readFileSync(absolute, 'utf8'))) {
    const target = resolveRef(file, ref);
    if (target) visit(target);
  }
}
for (const file of [...config.pages, ...config.extraAssets]) {
  try { visit(file); } catch (e) { errors.push(e.message); }
}
// The current site calls its existing remote RSVP endpoints directly; no local API exists.
// Fail closed if one is introduced, rather than silently publishing backend code as static files.
if(fs.existsSync(path.join(root,'api'))){
 const allowedApi=new Set(['comments.js','comment-admin.js','comment-audit-jobs.js']);
 for(const file of fs.readdirSync(path.join(root,'api')))if(!allowedApi.has(file))errors.push('Unreviewed API function: '+file);
}
if (errors.length) throw new Error(errors.join('\n'));
// Only clean the exact generated directory after all dependency validation passes.
if (path.resolve(out) !== path.join(root, 'dist-production')) throw new Error('Invalid output path');
if (fs.existsSync(out) && fs.lstatSync(out).isSymbolicLink()) throw new Error('Output cannot be a symlink');
fs.rmSync(out, { recursive: true, force: true });
let bytes = 0;
for (const file of [...files].sort()) {
  const destination = path.join(out, file);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(path.join(root, file), destination);
  bytes += fs.statSync(destination).size;
}
console.log(JSON.stringify({ pages: config.pages.length, files: files.size, bytes, megabytes: +(bytes / 1024 / 1024).toFixed(2), output: out }, null, 2));
