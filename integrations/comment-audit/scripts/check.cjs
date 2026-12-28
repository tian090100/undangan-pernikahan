const fs=require('fs'),path=require('path'),cp=require('child_process');
const dir=path.resolve(__dirname,'..'),root=path.resolve(dir,'../..');
const files=['core.cjs','server.cjs','gps.cjs','ip-enrichment.cjs','tests/browser.test.cjs','tests/core.test.cjs','tests/server.test.cjs','tests/enrichment.test.cjs','tests/gps.test.cjs'].map(f=>path.join(dir,f));
files.push(...['api/comments.js','api/comment-admin.js','api/comment-audit-jobs.js','wedding/kokoh-jelita/wishes.js','wedding/kokoh-jelita/comment-fingerprint.js','wedding/kokoh-jelita/guest-location.js','admin/comment-audit/admin.js','admin/comment-audit/admin-client.mjs','admin/comment-audit/helpers.mjs'].map(f=>path.join(root,f)));
for(const file of files){
 if(file===path.join(root,'admin/comment-audit/admin.js'))cp.execFileSync(process.execPath,['--input-type=module','--check'],{input:fs.readFileSync(file,'utf8'),stdio:['pipe','inherit','inherit']});
 else cp.execFileSync(process.execPath,['--check',file],{stdio:'inherit'});
}
const script=fs.readFileSync(path.join(root,'wedding/kokoh-jelita/comment-fingerprint.js'),'utf8');
for(const forbidden of ['geolocation','getUserMedia','RTCPeerConnection','clipboard','keydown'])if(script.includes(forbidden))throw Error('Forbidden collection: '+forbidden);
if(script.indexOf('createElement(\'canvas\')')<script.indexOf('async function fingerprint'))throw Error('Canvas must only run on submit');
const html=fs.readFileSync(path.join(root,'wedding/kokoh-jelita/index.html'),'utf8');
// Compare with the reviewed pre-audit release, even after this feature is committed.
const original=cp.execFileSync('git',['show','5c50036d80e137b1922a849f7208aea501277485:wedding/kokoh-jelita/index.html'],{cwd:root,encoding:'utf8'});
const gpsFragment=fs.readFileSync(path.join(dir,'gps-ui-fragment.html'),'utf8').trim();
if(html.split(gpsFragment).length!==2)throw Error('Exactly one short privacy line required');
if(/gps-panel|share-gps|clear-gps|gps-status|Bagikan lokasi|Lokasi belum dibagikan/.test(html))throw Error('GPS panel must not be rendered in the guest form');
const originalPrivacy='<p class="submission-privacy">Untuk menjaga keamanan buku tamu, alamat IP, waktu pengiriman, serta informasi dan ID acak browser dicatat secara privat oleh pengelola untuk menangani penyalahgunaan.</p>';
const bodyOf=s=>s.slice(s.indexOf('<body')).replace(/\r\n/g,'\n');
if(bodyOf(html.replace(gpsFragment,''))!==bodyOf(original.replace(originalPrivacy,'')))throw Error('Guest UI outside the privacy line changed');
console.log('Syntax and guest UI invariant checks passed for '+files.length+' scripts.');
