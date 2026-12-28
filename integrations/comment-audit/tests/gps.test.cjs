const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {gps}=require('../gps.cjs'),{makeCommentHandler}=require('../server.cjs');
const script=fs.readFileSync(path.resolve(__dirname,'../../../wedding/kokoh-jelita/guest-location.js'),'utf8');
const sample=()=>({consent:true,purpose:'guestbook_security',notice_version:'gps-v1',latitude:0,longitude:0,accuracy_m:50,captured_at:new Date().toISOString()});
function browser({enabled=true,denied=false,pending=false}={}){
 const elements=new Map(['share-gps','clear-gps','gps-status'].map(id=>[id,{hidden:false,disabled:false,textContent:'',listeners:{},addEventListener(n,f){this.listeners[n]=f;}}]));
 let calls=0,finish,requestedResolve;const requested=new Promise(resolve=>{requestedResolve=resolve;});
 const context={window:{isSecureContext:true,dapritaCommentAudit:{gpsEnabled:async()=>enabled}},document:{getElementById:id=>elements.get(id)},navigator:{geolocation:{getCurrentPosition(ok,fail,options){
  calls++;assert.equal(options.maximumAge,0);assert.equal(options.timeout,10000);
  finish=()=>denied?fail({code:1}):ok({coords:{latitude:0,longitude:0,accuracy:50},timestamp:Date.now()});
  requestedResolve();
  if(!pending)finish();
 }}},Date,Math,Promise};
 vm.runInNewContext(script,context);return {elements,api:context.window.dapritaGuestLocation,calls:()=>calls,
  requested,click:()=>elements.get('share-gps').listeners.click(),cancel:()=>elements.get('clear-gps').listeners.click(),finish:()=>finish()};
}
test('GPS never requested on page view or payload/submit without explicit opt-in',()=>{
 const b=browser();assert.equal(b.calls(),0);assert.equal(b.api.payload(),null);assert.equal(b.calls(),0);
 assert.doesNotMatch(script,/watchPosition|localStorage|sessionStorage|fetch\(/);
});
test('GPS requires user click plus permission; denial and disabled feature remain optional',async()=>{
 const yes=browser();await yes.click();assert.equal(yes.calls(),1);assert.equal(yes.api.payload().consent,true);
 const no=browser({denied:true});await no.click();assert.equal(no.api.payload(),null);assert.match(no.elements.get('gps-status').textContent,/tetap bisa mengirim/);
 const disabled=browser({enabled:false});await disabled.click();assert.equal(disabled.calls(),0);assert.equal(disabled.api.payload(),null);
});
test('cancel clears GPS and ignores a position callback that arrives later',async()=>{
 const b=browser({pending:true});const waiting=b.click();await b.requested;
 b.cancel();b.finish();await waiting;assert.equal(b.api.payload(),null);assert.equal(b.elements.get('share-gps').disabled,false);
 const ready=browser();await ready.click();ready.api.clear();assert.equal(ready.api.payload(),null);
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
