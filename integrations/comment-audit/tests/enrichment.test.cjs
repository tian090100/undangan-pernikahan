const {test}=require('node:test'),assert=require('node:assert/strict');
const {createEnricher,publicIp}=require('../ip-enrichment.cjs');
const {makeAdminHandler}=require('../server.cjs');
const env={AUDIT_IP_PROVIDER:'ipwhois'},token='a'.repeat(64),id='00000000-0000-4000-8000-000000000001';
const payload=ip=>({ip,success:true,connection:{asn:15169,isp:'Fixture network'},city:'Fixture city',region:'Fixture region',country:'Fixture country',latitude:123,longitude:456});
function response(){return {setHeader(){},end(s){this.data=JSON.parse(s);}};}
test('only public IP addresses reach provider, never private/reserved/invalid',async()=>{
 const enrich=createEnricher();let count=0;
 for(const ip of ['','not-ip','127.0.0.1','10.1.2.3','100.64.1.1','192.0.2.1','198.51.100.10','203.0.113.1','::1','fe80::1','::ffff:127.0.0.1','2001:db8::1']){
  assert.equal(publicIp(ip),false,ip);assert.equal((await enrich(ip,env,()=>{count++;})).status,'skipped');
 }
 assert.equal(count,0);assert(publicIp('8.8.8.8'));assert(publicIp('2606:4700:4700::1111'));
});
test('free HTTPS lookup works without key, caches, and only keeps safe snapshot fields',async()=>{
 const enrich=createEnricher();let calls=0;
 const fetcher=async(url,options)=>{calls++;assert.equal(new URL(url).host,'ipwho.is');assert.equal(new URL(url).searchParams.has('key'),false);assert.equal(options.redirect,'error');return Response.json(payload('8.8.8.8'));};
 const first=await enrich('8.8.8.8',{...env,AUDIT_IP_API_KEY:'DO-NOT-SEND'},fetcher);
 assert.equal(first.status,'done');assert.equal(first.city,'Fixture city');assert.equal(first.isp,'Fixture network');assert.equal(first.asn,15169);
 assert.equal(first.latitude,undefined);assert.equal(first.longitude,undefined);assert.equal(first.vpn,null);
 assert.deepEqual(await enrich('8.8.8.8',env,fetcher),first);assert.equal(calls,1);
});
test('429 obeys Retry-After across IPs and never falls back to paid provider',async()=>{
 const enrich=createEnricher();let calls=0;
 const f=async()=>{calls++;return new Response('',{status:429,headers:{'Retry-After':'3600'}});};
 const a=await enrich('8.8.8.8',env,f),b=await enrich('1.1.1.1',env,f);
 assert.equal(a.status,'failed');assert.equal(a.reason,'rate_limited');assert.equal(a.retry_after,b.retry_after);assert.equal(calls,1);
});
test('IPv6 response accepts equivalent compressed spelling',async()=>{
 const result=await createEnricher()('2606:4700:4700:0:0:0:0:1111',env,async()=>Response.json(payload('2606:4700:4700::1111')));
 assert.equal(result.status,'done');
});
test('provider errors/timeouts/mismatched IPs are bounded failures, not false locations',async()=>{
 for(const f of [async()=>{throw Error('timeout');},async()=>Response.json({success:false}),async()=>Response.json(payload('1.1.1.1')),async()=>new Response('bad-json')]){
  const result=await createEnricher()('8.8.8.8',env,f);assert.equal(result.status,'failed');assert(result.retry_after);assert.equal(result.city,undefined);
 }
 assert.deepEqual(await createEnricher()('8.8.8.8',{},()=>{throw Error('must not call');}),{status:'skipped'});
 assert.deepEqual(await createEnricher()('8.8.8.8',{AUDIT_IP_PROVIDER:'ipinfo'},()=>{throw Error('must not call');}),{status:'skipped'});
});
test('admin enrichment requires auth before provider and ignores client-supplied IP',async()=>{
 let calls=0,saved;const fetcher=async(url)=>{calls++;assert.equal(new URL(url).pathname,'/9.9.9.9');return Response.json(payload('9.9.9.9'));};
 const store={async rpc(n,p){
  if(p.p_token!==token)return {error:'unauthorized'};
  if(p.p_action==='export')return {record:{id,ip_address:'9.9.9.9/32'}};
  assert.equal(p.p_action,'save_enrichment');saved=p.p_params.snapshot;return {enrichment:saved};
 }};
 const handler=makeAdminHandler({env,store,fetcher});
 for(const t of [undefined,'b'.repeat(64)]){const r=response();await handler({method:'POST',headers:{},body:{action:'enrich',id,token:t}},r);assert.equal(r.statusCode,401);}
 assert.equal(calls,0);
 const r=response();await handler({method:'POST',headers:{},body:{action:'enrich',token,id,ip:'1.1.1.1'}},r);
 assert.equal(r.statusCode,200);assert.equal(r.data.enrichment.city,'Fixture city');assert.equal(saved.provider,'ipwhois');assert.equal(calls,1);
});
test('stored successful snapshot or cooldown avoids repeated lookups',async()=>{
 for(const enrichment of [{status:'done',city:'Historical city'},{status:'failed',retry_after:new Date(Date.now()+60000).toISOString()}]){
  const handler=makeAdminHandler({env,store:{async rpc(){return {record:{id,ip_address:'8.8.8.8',enrichment}};}},fetcher(){throw Error('must not fetch');}});
  const r=response();await handler({method:'POST',headers:{},body:{action:'enrich',id,token}},r);assert.equal(r.statusCode,200);assert.deepEqual(r.data.enrichment,enrichment);
 }
});
test('provider failure still returns an audit result and saves retry state',async()=>{
 let snapshot;
 const store={async rpc(n,p){if(p.p_action==='export')return {record:{id,ip_address:'8.8.4.4'}};snapshot=p.p_params.snapshot;return {enrichment:snapshot};}};
 const r=response();await makeAdminHandler({env,store,fetcher:async()=>{throw Error('offline');}})({method:'POST',headers:{},body:{action:'enrich',id,token}},r);
 assert.equal(r.statusCode,200);assert.equal(snapshot.status,'failed');assert(snapshot.retry_after);
});
