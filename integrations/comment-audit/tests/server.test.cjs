const {test}=require('node:test'),assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {makeCommentHandler,makeAdminHandler,makeJobsHandler,enrich,createStore}=require('../server.cjs');
const {matchWatchlist}=require('../core.cjs');
const env={VERCEL:'1',AUDIT_COOKIE_SECRET:'s'.repeat(48)},logger={warn(){},error(){}};
function response(){return{headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v},end(b){this.text=b;this.data=JSON.parse(b)}}}
const comment=()=>({id:crypto.randomUUID(),name:'Fixture tamu',message:'Selamat untuk kalian',attendance:'Hadir',guests:2});
function store(){const rows=[],audit=[];return{rows,audit,async rpc(name,p){
 if(name==='audit_comment_config')return{enabled:true};
 if(name!=='audit_submit_comment')throw Error('unexpected');
 const hits=matchWatchlist([{id:'fixture',type:'cidr',value:'27.121.112.0/24',reason:'test',is_active:true}],p.p_meta,p.p_comment);
 const row={...p.p_comment,created_at:'2026-12-27T00:00:00.000Z'};rows.push({...row,held:hits.length>0});audit.push(p.p_meta);
 return{comment:row,match_count:hits.length};
 }}}
test('normal vs held use identical HTTP status, response keys and message; held is not public',async()=>{
 const s=store(),handler=makeCommentHandler({env,store:s,logger}),results=[];
 for(const ip of ['192.0.2.1','27.121.112.176']){const r=response();await handler({method:'POST',headers:{origin:'https://www.daprita.web.id','x-forwarded-for':ip},body:comment()},r);results.push(r)}
 assert.equal(results[0].statusCode,201);assert.equal(results[1].statusCode,201);assert.deepEqual(Object.keys(results[0].data[0]),Object.keys(results[1].data[0]));
 assert.equal(s.rows.filter(r=>!r.held).length,1);assert(!results[1].text.includes('held'));assert.equal(s.audit.length,2);
});
test('invalid fingerprint does not prevent comment; client IP/port cannot override server',async()=>{
 const s=store(),r=response();await makeCommentHandler({env,store:s,logger})({method:'POST',headers:{'x-forwarded-for':'192.0.2.1'},body:{...comment(),ip:'127.0.0.1',source_port:1234,fingerprint:{garbage:'x'.repeat(5000)}}},r);
 assert.equal(r.statusCode,201);assert.equal(s.audit[0].fingerprint,null);assert.equal(s.audit[0].ip,'192.0.2.1');assert.equal(s.audit[0].source_port,null);
});
test('GET issues cookies without collecting fingerprint or creating comments',async()=>{
 const s=store(),r=response();await makeCommentHandler({env,store:s,logger})({method:'GET',headers:{}},r);assert.equal(r.statusCode,200);assert.equal(r.headers['set-cookie'].length,2);assert.equal(s.rows.length,0);
});
test('live runtime switch disables enhanced auditing without code deployment',async()=>{
 let meta;const s={async rpc(n,p){if(n==='audit_comment_config')return{enabled:false};meta=p;return{comment:p.p_comment,match_count:0}}},r=response();
 await makeCommentHandler({env,store:s,logger})({method:'POST',headers:{},body:comment()},r);assert.equal(r.statusCode,201);assert.equal(meta.p_enabled,false);assert.deepEqual(meta.p_meta,{});
});
test('comment ingress never contacts an enrichment provider',async()=>{
 const s=store(),r=response();await makeCommentHandler({env:{...env,AUDIT_IP_PROVIDER:'ipinfo',AUDIT_IP_API_KEY:'fixture'},store:s,logger})({method:'POST',headers:{},body:comment()},r);assert.equal(r.statusCode,201);
 assert.equal((await enrich('8.8.8.8',{AUDIT_IP_PROVIDER:'ipinfo',AUDIT_IP_API_KEY:'fixture'},async()=>{throw Error('offline')})).status,'failed');
 assert.deepEqual(await enrich('8.8.8.8',{}),{status:'skipped'});
});
test('anonymous audit read/export/action denied before any private query',async()=>{
 let calls=0;const h=makeAdminHandler({env,store:{async rpc(){calls++;throw Error('never')}}});
 for(const action of ['list','export','hold','watchlist']){const r=response();await h({method:'POST',headers:{},body:{action}},r);assert.equal(r.statusCode,401)}assert.equal(calls,0);
});
test('forged and expired admin tokens are rejected by authorization RPC',async()=>{
 const r=response();await makeAdminHandler({env,store:{async rpc(){return{error:'unauthorized'}}}})({method:'POST',headers:{},body:{action:'list',token:'f'.repeat(64)}},r);assert.equal(r.statusCode,401);
});
test('cross-site POST cannot submit and unconfigured cookies fail closed',async()=>{
 const s=store(),h=makeCommentHandler({env,store:s,logger}),r=response();await h({method:'POST',headers:{origin:'https://evil.example',host:'undangan-pernikahan-preview.vercel.app','sec-fetch-site':'cross-site'},body:comment()},r);assert.equal(r.statusCode,403);assert.equal(s.rows.length,0);
 const other=response();await makeCommentHandler({env:{},store:s,logger})({method:'GET',headers:{}},other);assert.equal(other.statusCode,503);
});
test('same-origin preview deployment can read GPS config; mismatched or insecure origins cannot',async()=>{
 const s=store(),h=makeCommentHandler({env:{...env,AUDIT_GPS_ENABLED:'true'},store:s,logger});
 const preview=response();await h({method:'GET',headers:{origin:'https://undangan-pernikahan-preview.vercel.app',host:'undangan-pernikahan-preview.vercel.app','sec-fetch-site':'same-origin'}},preview);
 assert.equal(preview.statusCode,200);assert.deepEqual(preview.data,{auditEnabled:true,gpsEnabled:true});
 const alias=response();await makeCommentHandler({env:{...env,AUDIT_GPS_ENABLED:'true',VERCEL_URL:'undangan-pernikahan-abc123-daprita.vercel.app',VERCEL_BRANCH_URL:'undangan-pernikahan-git-review-daprita.vercel.app'},store:s,logger})({method:'GET',headers:{origin:'https://undangan-pernikahan-git-review-daprita.vercel.app',host:'undangan-pernikahan-abc123-daprita.vercel.app','sec-fetch-site':'same-origin'}},alias);
 assert.equal(alias.statusCode,200);assert.equal(alias.data.gpsEnabled,true);
 for(const headers of [
  {origin:'https://evil.example',host:'undangan-pernikahan-preview.vercel.app','sec-fetch-site':'cross-site'},
  {origin:'http://undangan-pernikahan-preview.vercel.app',host:'undangan-pernikahan-preview.vercel.app','sec-fetch-site':'same-origin'},
  {origin:'https://undangan-pernikahan-preview.vercel.app',host:'undangan-pernikahan-preview.vercel.app','sec-fetch-site':'cross-site'}
 ]){const blocked=response();await h({method:'GET',headers},blocked);assert.equal(blocked.statusCode,403)}
});
test('background job requires a cron secret, never exposed to visitors',async()=>{const r=response();await makeJobsHandler({env:{CRON_SECRET:'fixture'}})({method:'GET',headers:{}},r);assert.equal(r.statusCode,401)});
module.exports={response};
test('server store supports modern secret key without a non-JWT Bearer header and keeps legacy JWT support',async()=>{
 for(const key of ['sb_secret_fixture-only','eyJfixture.legacy.signature']){
  let headers;const store=createStore({SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:key},async(url,options)=>{headers=options.headers;assert.equal(url,'https://example.supabase.co/rest/v1/rpc/audit_comment_config');return Response.json({enabled:true});});
  assert.deepEqual(await store.rpc('audit_comment_config',{}),{enabled:true});assert.equal(headers.apikey,key);
  assert.equal(headers.Authorization,key.startsWith('eyJ')?'Bearer '+key:undefined);
 }
 await assert.rejects(createStore({SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_publishable_fixture'},()=>{throw Error('must not send');}).rpc('test',{}),/database_unconfigured/);
});
