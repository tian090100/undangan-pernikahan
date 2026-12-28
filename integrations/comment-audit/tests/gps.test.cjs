const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {gps}=require('../gps.cjs'),{makeCommentHandler}=require('../server.cjs');
const script=fs.readFileSync(path.resolve(__dirname,'../../../wedding/kokoh-jelita/guest-location.js'),'utf8');
const sample=()=>({consent:true,purpose:'guestbook_security',notice_version:'gps-v1',latitude:0,longitude:0,accuracy_m:50,captured_at:new Date().toISOString()});
function browser({enabled=true,denied=false,pending=false,staleFirst=false,permission='granted'}={}){
 const listeners={};
 const openButton={addEventListener(n,f,options){listeners[n]={f,options};}};
 let calls=0,finish,requestedResolve;const requested=new Promise(resolve=>{requestedResolve=resolve;});
 const context={window:{isSecureContext:true,dapritaCommentAudit:{gpsEnabled:async()=>enabled}},
  document:{getElementById:id=>id==='open-invitation'?openButton:null},
  navigator:{permissions:{query:async()=>({state:permission})},
   geolocation:{getCurrentPosition(ok,fail,options){
    calls++;assert.equal(options.maximumAge,0);assert.equal(options.timeout,10000);
    const stale=staleFirst&&calls===1;
    finish=()=>denied?fail({code:1}):ok({coords:{latitude:0,longitude:0,accuracy:50},timestamp:Date.now()-(stale?600000:0)});
    requestedResolve();
    if(!pending)finish();
   }}},Date,Math,Promise};
 vm.runInNewContext(script,context);
 let opened=false;
 return {api:context.window.dapritaGuestLocation,calls:()=>calls,requested,
  click(){const l=listeners.click;if(!l||(opened&&l.options?.once))return;opened=true;return l.f();},
  finish:()=>finish()};
}
test('GPS never requested on page view or payload without opening the invitation',async()=>{
 const b=browser();assert.equal(b.calls(),0);assert.equal(b.api.payload(),null);
 assert.equal(await b.api.payloadForSubmit(),null);assert.equal(b.calls(),0);
 assert.doesNotMatch(script,/watchPosition|localStorage|sessionStorage|fetch\(/);
});
test('GPS is requested once when the invitation is opened; denial and disabled feature remain optional',async()=>{
 const yes=browser();await yes.click();yes.click();assert.equal(yes.calls(),1);
 assert.equal(yes.api.payload().consent,true);assert.equal(yes.api.payload().notice_version,'gps-v1');
 const no=browser({denied:true});await no.click();assert.equal(no.api.payload(),null);
 assert.equal(await no.api.payloadForSubmit(),null);assert.equal(no.calls(),1);
 const disabled=browser({enabled:false});await disabled.click();assert.equal(disabled.calls(),0);
 assert.equal(disabled.api.payload(),null);
});
test('stale position is dropped and only refreshed silently when permission is already granted',async()=>{
 const b=browser({staleFirst:true});await b.click();assert.equal(b.api.payload(),null);
 const refreshed=await b.api.payloadForSubmit();assert.equal(b.calls(),2);assert.equal(refreshed.consent,true);
 const revoked=browser({staleFirst:true,permission:'prompt'});await revoked.click();
 assert.equal(await revoked.api.payloadForSubmit(),null);assert.equal(revoked.calls(),1);
});
test('clear ignores a position callback that arrives later',async()=>{
 const b=browser({pending:true});const waiting=b.click();await b.requested;
 b.api.clear();b.finish();await waiting;assert.equal(b.api.payload(),null);
 const ready=browser();await ready.click();ready.api.clear();assert.equal(ready.api.payload(),null);
});
test('guest form has no GPS panel, only the short privacy line',()=>{
 const html=fs.readFileSync(path.resolve(__dirname,'../../../wedding/kokoh-jelita/index.html'),'utf8');
 assert.doesNotMatch(html,/gps-panel|share-gps|clear-gps|gps-status|Bagikan lokasi|Lokasi belum dibagikan|guest-location\.css/);
 assert.equal(html.split('Data teknis dicatat untuk keamanan buku tamu.').length,2);
 assert.match(html,/guest-location\.js\?v=2/);
});
test('GPS payload validation rejects missing consent, invalid coordinates and stale data',()=>{
 const good=gps({...sample(),extra:'must not persist'});assert.equal(good.source,'browser_geolocation');assert.equal(good.extra,undefined);
 for(const bad of [null,{}, {...sample(),consent:false},{...sample(),latitude:91},{...sample(),longitude:181},
  {...sample(),accuracy_m:-1},{...sample(),latitude:'0'},{...sample(),captured_at:new Date(Date.now()-600000).toISOString()},
  {...sample(),captured_at:new Date(Date.now()+120000).toISOString()},{...sample(),extra:'x'.repeat(2000)}])assert.equal(gps(bad),null);
});
test('server stores consenting GPS only in private metadata; invalid/refused/disabled never blocks comment',async()=>{
 for(const [value,enabled,expectGps] of [[sample(),true,true],[{...sample(),consent:false},true,false],[null,true,false],[sample(),false,false]]){
  let meta;const store={async rpc(name,p){if(name==='audit_comment_config')return {enabled:true};meta=p.p_meta;return {comment:{...p.p_comment,created_at:new Date().toISOString()},match_count:0};}};
  const result={setHeader(){},end(s){this.data=JSON.parse(s);}};
  await makeCommentHandler({env:{AUDIT_COOKIE_SECRET:'s'.repeat(48),AUDIT_GPS_ENABLED:String(enabled)},store,logger:{warn(){},error(){}}})({method:'POST',headers:{},body:{id:crypto.randomUUID(),name:'Fixture',message:'Ucapan sopan',attendance:'Hadir',guests:1,gps:value}},result);
  assert.equal(result.statusCode,201);assert.equal(!!meta.gps,expectGps);assert.equal(result.data[0].gps,undefined);
 }
});
