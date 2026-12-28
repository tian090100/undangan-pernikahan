const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),out=path.join(root,'dist-production/admin/comment-audit');
test('admin module graph is included, development files excluded from static build',()=>{
 const names=fs.readdirSync(out).sort();
 assert.deepEqual(names,['admin-client.mjs','admin.css','admin.js','helpers.mjs','index.html']);
 for(const name of names)assert(fs.readFileSync(path.join(out,name)).equals(fs.readFileSync(path.join(root,'admin/comment-audit',name))));
});
test('hidden login, drawers and confirmation remain hidden despite layout display rules',()=>{
 const css=fs.readFileSync(path.join(out,'admin.css'),'utf8');
 assert.match(css,/\[hidden\]\s*\{\s*display:\s*none\s*!important/);
});
