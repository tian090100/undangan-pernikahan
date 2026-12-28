import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import * as helpers from './helpers.mjs';
import {createAdminClient, nextCursor, formatWib} from './admin-client.mjs';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const {makeAdminHandler} = require('../../integrations/comment-audit/server.cjs');
const deferred = () => {let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject};};

// Execute the actual UI controller with a minimal DOM, delaying requests deliberately.
// This checks state/session behavior; it is not a substitute for visual browser QA.
async function controller(api) {
  class Element {
    constructor() {this.children=[];this.hidden=true;this.value='';this.dataset={};this.listeners={};this.classList={toggle(){}};}
    append(...nodes) {this.children.push(...nodes);}
    replaceChildren(...nodes) {this.children=nodes;}
    setAttribute() {} focus() {} reset() {} remove() {} click() {}
    addEventListener(name, fn) {this.listeners[name]=fn;}
  }
  const elements = new Map();
  const document = {getElementById(id) {if(!elements.has(id)) elements.set(id,new Element());return elements.get(id);},
    createElement() {return new Element();},addEventListener(){},body:new Element()};
  const context = vm.createContext({...helpers,createAdminClient:()=>api,nextCursor,formatWib,document,
    window:{scrollTo(){}},setTimeout:()=>0,clearTimeout(){},Blob,URL,console});
  const source = (await readFile(new URL('./admin.js',import.meta.url),'utf8')).replace(/^import[\s\S]*?;\s*/gm,'');
  vm.runInContext(source+'\nglobalThis.hooks={state,showAdmin,showLogin,loadComments,loadWatchlist,loadEnrichment,renderDetail,moderate};',context);
  return {h:context.hooks,e:elements};
}

test('changing filter mid-request ignores stale page and stale unauthorized response', async () => {
  const pending=[];
  const {h}=await controller({list:()=>{const p=deferred();pending.push(p);return p.promise;},clearSession(){throw Error('stale 401 cleared session');}});
  h.showAdmin();
  const first=h.loadComments({reset:true});
  h.state.status='held';
  const second=h.loadComments({reset:true});
  pending[1].resolve({comments:[{id:'held',moderation_status:'held'}]});await second;
  pending[0].reject(Object.assign(new Error('unauthorized'),{status:401}));await first;
  assert.equal(h.state.loggedIn,true);assert.equal(h.state.comments[0].id,'held');
  assert.equal(h.state.loadingList,false);
});

test('logout clears private data and pending list/watchlist cannot repopulate it', async () => {
  const list=deferred(),watch=deferred();
  const {h,e}=await controller({list:()=>list.promise,watchlist:()=>watch.promise});
  h.showAdmin();
  const a=h.loadComments({reset:true}),b=h.loadWatchlist();
  e.get('watch-reason').value='private reason';
  h.showLogin();
  list.resolve({comments:[{id:'private'}]});watch.resolve({watchlist:[{value:'private'}]});
  await Promise.all([a,b]);
  assert.equal(h.state.comments.length,0);assert.equal(h.state.watchlist.length,0);
  assert.equal(e.get('comment-list').children.length,0);assert.equal(e.get('watch-list').children.length,0);
  assert.equal(e.get('watch-reason').value,'');assert.equal(e.get('admin-view').hidden,true);
});

test('logout cancels pending publish confirmation without a mutation', async () => {
  let mutations=0;
  const {h}=await controller({publish:async()=>{mutations++;}});
  h.showAdmin();
  const pending=h.moderate('publish',{id:'fixture',moderation_status:'held'});
  h.showLogin();await pending;
  assert.equal(mutations,0);
});

test('detail enrichment updates loaded record while late lookup after logout is ignored', async () => {
  const waiting=deferred();
  const {h}=await controller({enrich:()=>waiting.promise});
  h.showAdmin();h.state.comments=[{id:'fixture',ip_address:'8.8.8.8'}];
  const lookup=h.loadEnrichment('fixture');
  waiting.resolve({enrichment:{status:'done',city:'Fixture city',isp:'Fixture ISP'}});await lookup;
  assert.equal(h.state.comments[0].enrichment.city,'Fixture city');
  const late=deferred();
  const second=await controller({enrich:()=>late.promise});
  second.h.showAdmin();second.h.state.comments=[{id:'fixture',ip_address:'8.8.8.8'}];
  const pending=second.h.loadEnrichment('fixture');second.h.showLogin();
  late.resolve({enrichment:{status:'done',city:'Private city'}});await pending;
  assert.equal(second.h.state.comments.length,0);
  assert.equal(second.e.get('detail-body').children.length,0);
});

test('admin detail distinguishes consented GPS from IP estimate and missing GPS',async()=>{
 const {h,e}=await controller({});h.showAdmin();
 h.state.comments=[{id:'fixture',moderation_status:'held',gps:{consent:true,latitude:0,longitude:0,accuracy_m:50,captured_at:'2026-12-27T03:00:00Z',notice_version:'gps-v1',purpose:'guestbook_security'}}];
 h.state.selectedId='fixture';h.renderDetail();
 const allText=node=>[node.textContent||'',...node.children.map(allText)].join(' ');
 assert.match(allText(e.get('detail-body')),/GPS dibagikan tamu/);
 assert.match(allText(e.get('detail-body')),/0, 0/);
 assert.match(allText(e.get('detail-body')),/50 meter/);
 h.state.comments[0].gps=null;h.renderDetail();
 assert.match(allText(e.get('detail-body')),/Tidak dibagikan/);
});

test('old unauthorized response or logout cannot clear a newer adapter session', async () => {
  const oldList=deferred(),oldLogout=deferred(),bodies=[];let login=0;
  const client=createAdminClient({fetchImpl:async(_url,opts)=>{
    const b=JSON.parse(opts.body);bodies.push(b);
    if(b.action==='login')return Response.json({token:String(++login).repeat(64),expires_in:28800});
    if(b.action==='logout')return oldLogout.promise;
    if(b.action==='list'&&b.token==='1'.repeat(64))return oldList.promise;
    return Response.json({comments:[]});
  }});
  await client.login('fixture','dummy');const pending=client.list();const logout=client.logout();
  await client.login('fixture','dummy');
  oldList.resolve(Response.json({error:'unauthorized'},{status:401}));
  await assert.rejects(pending);oldLogout.resolve(Response.json({ok:true}));await logout;
  await client.list();assert.equal(bodies.at(-1).token,'2'.repeat(64));
});

test('IPv6 watchlist uses actual host-bit boundaries', () => {
  assert.equal(helpers.isCanonicalCidr('2001:db8::/32'),true);
  assert.equal(helpers.isCanonicalCidr('2001:db8:1::/32'),false);
  assert.equal(helpers.isCanonicalCidr('2001:db8:0:1::/64'),true);
  assert.equal(helpers.isCanonicalCidr('2001:db8:0:0:abcd:0:0:0/80'),true);
});

test('MuseAI adapter connects to actual admin HTTP handler (isolated store, no Supabase)', async () => {
  const token='a'.repeat(64),record={id:'00000000-0000-4000-8000-000000000001',created_at:'2026-12-27T03:00:00Z',message:'Fixture only'};
  const store={async rpc(name,args){
    if(name==='rexy_registry_admin')return args.p_action==='login'?{token,expires_in:28800}:{ok:true};
    if(args.p_token!==token)return {error:'unauthorized'};
    if(args.p_action==='authorize')return {ok:true};
    if(args.p_action==='list')return {comments:[record]};
    if(args.p_action==='export')return {record:{...record}};
    if(args.p_action==='watchlist')return {watchlist:[]};
    return {ok:true};
  }};
  const handler=makeAdminHandler({env:{},store});
  const client=createAdminClient({fetchImpl:async(_url,opts)=>{
    const headers={};let result;
    await handler({method:opts.method,headers:{origin:'https://www.daprita.web.id'},body:JSON.parse(opts.body)},
      {statusCode:200,setHeader(k,v){headers[k]=v;},end(body){result=new Response(body,{status:this.statusCode,headers});}});
    return result;
  }});
  await client.login('fixture','dummy');
  assert.equal((await client.list()).comments[0].id,record.id);
  assert.equal((await client.exportJson(record.id)).timestamp_utc,record.created_at);
  assert.match(await(await client.exportCsv(record.id)).text(),/timestamp_wib/);
  assert.deepEqual(await client.watchlist(),{watchlist:[]});
  assert.deepEqual(await client.hold(record.id),{ok:true});
  assert.deepEqual(await client.publish(record.id),{ok:true});
  assert.deepEqual(await client.softDelete(record.id),{ok:true});
  await client.logout();await assert.rejects(client.list(),e=>e.status===401);
});
