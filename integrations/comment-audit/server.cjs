'use strict';
const core=require('./core.cjs');
const {enrich}=require('./ip-enrichment.cjs');
const {gps}=require('./gps.cjs');
const clip=(s,n)=>typeof s==='string'?s.slice(0,n):null;
function createStore(env,fetcher=fetch){return {async rpc(name,params){
 const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY;
 if(!env.SUPABASE_URL||!key||(!key.startsWith('sb_secret_')&&!key.startsWith('eyJ')))throw Error('database_unconfigured');
 const url=new URL(env.SUPABASE_URL);if(url.protocol!=='https:')throw Error('database_unconfigured');
 const response=await fetcher(url.origin+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{}),'Content-Type':'application/json'},body:JSON.stringify(params),signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('database_unavailable');return response.json();
 }};}
function respond(res,status,data){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.end(JSON.stringify(data))}
async function body(req){if(req.body&&typeof req.body==='object'){if(Buffer.byteLength(JSON.stringify(req.body))>65536)throw Error('payload');return req.body}let text='';if(typeof req.body==='string')text=req.body;else for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>65536)throw Error('payload')}if(Buffer.byteLength(text)>65536)throw Error('payload');return JSON.parse(text)}
function originAllowed(req,env){const origin=core.header(req,'origin'),site=core.header(req,'sec-fetch-site');if(!origin)return !site||['same-origin','same-site','none'].includes(site);const allowed=(env.AUDIT_PUBLIC_ORIGINS||'https://www.daprita.web.id,https://daprita.web.id').split(',').map(value=>value.trim());if(allowed.includes(origin))return true;try{const url=new URL(origin),hosts=[core.header(req,'x-forwarded-host'),core.header(req,'host'),env.VERCEL_URL,env.VERCEL_BRANCH_URL,env.VERCEL_PROJECT_PRODUCTION_URL].flatMap(value=>String(value||'').split(',')).map(value=>value.trim().toLowerCase()).filter(Boolean);return url.protocol==='https:'&&hosts.includes(url.host.toLowerCase())&&(!site||site==='same-origin')}catch{return false}}
function makeCommentHandler({env=process.env,store=createStore(env),logger=console}={}){return async(req,res)=>{
 if(!originAllowed(req,env))return respond(res,403,{error:'forbidden'});
 if(!['GET','POST'].includes(req.method))return respond(res,405,{error:'method'});
 try{
 const ids=core.identities(req,env.AUDIT_COOKIE_SECRET);if(ids.setCookies.length)res.setHeader('Set-Cookie',ids.setCookies);
 const config=await store.rpc('audit_comment_config',{});
 const enabled=env.AUDIT_LOG_ENABLED!=='false'&&config.enabled!==false;
 if(req.method==='GET')return respond(res,200,{auditEnabled:enabled,gpsEnabled:enabled&&env.AUDIT_GPS_ENABLED==='true'});
 const b=await body(req);if(!core.validComment(b))return respond(res,400,{error:'invalid'});
 const fp=enabled?core.fingerprint(b.fingerprint):null;
 const ip=core.ipFromRequest(req,env);
 const meta=enabled?{...core.pageMetadata(b.page_url),visitor_id:ids.visitor_id,session_id:ids.session_id,ip:ip.ip,ip_source:ip.source,
  source_port:null,source_port_status:'not_exposed_by_vercel',user_agent:clip(core.header(req,'user-agent'),1024),
  client_hints:{ua:clip(core.header(req,'sec-ch-ua'),512),platform:clip(core.header(req,'sec-ch-ua-platform'),160),mobile:clip(core.header(req,'sec-ch-ua-mobile'),16)},
  accept_language:clip(core.header(req,'accept-language'),256),referer_path:clip(core.header(req,'referer').split('?')[0].split('#')[0],512),
  origin:clip(core.header(req,'origin'),512),request_id:clip(core.header(req,'x-vercel-id'),256),
  browser_id:core.uuid.test(b.browser_id||'')?b.browser_id:null,fingerprint:fp,
  gps:env.AUDIT_GPS_ENABLED==='true'?gps(b.gps):null}:{};
 const comment={id:b.id,name:b.name.trim(),message:b.message.trim(),attendance:b.attendance,guests:b.guests};
 const result=await store.rpc('audit_submit_comment',{p_comment:comment,p_meta:meta,p_enabled:enabled});
 if(result.error)return respond(res,result.error==='conflict'?409:400,{error:result.error});
 // Moderation details never leave the private store. A normal and held submission
 // have the same status, keys and acknowledgement, including on idempotent retry.
 if(result.match_count>0)logger.warn(JSON.stringify({event:'comment_watchlist_hit',comment_id:b.id,invitation_id:'kokoh-jelita',name:comment.name,ip:meta.ip??null,time_wib:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'long'}).format(new Date(result.comment.created_at)),isp:null,city:null,match_reasons:result.match_reasons||[],match_count:result.match_count}));
 return respond(res,201,[result.comment]);
 }catch(error){logger.error(JSON.stringify({event:'comment_submit_failed',reason:['payload','cookie_secret_missing','database_unconfigured'].includes(error.message)?error.message:'unavailable'}));return respond(res,error.message==='payload'?413:503,{error:'unavailable'})}
 };}
function makeAdminHandler({env=process.env,store=createStore(env),fetcher=fetch}={}){return async(req,res)=>{
 if(!originAllowed(req,env))return respond(res,403,{error:'forbidden'});if(req.method!=='POST')return respond(res,405,{error:'method'});
 try{const b=await body(req);if(!b||typeof b.action!=='string')return respond(res,400,{error:'invalid'});
 let token=b.token;
 if(b.action==='login'){
  if(typeof b.username!=='string'||b.username.length>80||typeof b.password!=='string'||b.password.length>128)return respond(res,400,{error:'invalid'});
  const login=await store.rpc('rexy_registry_admin',{p_action:'login',p_username:b.username.trim().toLowerCase(),p_password:b.password});
  if(login.error)return respond(res,login.error==='locked'?429:401,{error:'unauthorized'});
  token=login.token;const auth=await store.rpc('audit_comment_admin',{p_action:'authorize',p_token:token,p_params:{}});
  if(auth.error){await store.rpc('rexy_registry_admin',{p_action:'logout',p_token:token});return respond(res,403,{error:'forbidden'})}
  return respond(res,200,{token,expires_in:login.expires_in});
 }
 if(typeof token!=='string'||!(/^[a-f0-9]{64}$/).test(token))return respond(res,401,{error:'unauthorized'});
 if(b.action==='logout'){await store.rpc('rexy_registry_admin',{p_action:'logout',p_token:token});return respond(res,200,{ok:true})}
 const allowed=['list','export','enrich','hold','publish','delete','watchlist','save_watchlist'];if(!allowed.includes(b.action))return respond(res,400,{error:'invalid'});
 const params={id:b.id||null,before:b.before||null,status:b.status||'all',hits:!!b.hits,watch:b.watch||null};
 if(['export','enrich','hold','publish','delete'].includes(b.action)&&!core.uuid.test(b.id||''))return respond(res,400,{error:'invalid'});
 if(b.action==='enrich'){
  // Authorization + IP come from the stored record, never from request payload.
  const found=await store.rpc('audit_comment_admin',{p_action:'export',p_token:token,p_params:{id:b.id}});
  if(found.error)return respond(res,found.error==='unauthorized'?401:400,{error:found.error});
  const record=found.record;if(!record)return respond(res,404,{error:'not_found'});
  const previous=record.enrichment;
  if(previous?.status==='done'||Date.parse(previous?.retry_after)>Date.now())return respond(res,200,{enrichment:previous});
  if(!record.ip_address)return respond(res,200,{enrichment:{status:'skipped',reason:'no_ip'}});
  const snapshot=await enrich(record.ip_address.split('/')[0],env,fetcher);
  const saved=await store.rpc('audit_comment_admin',{p_action:'save_enrichment',p_token:token,p_params:{id:b.id,snapshot}});
  if(saved.error)return respond(res,saved.error==='unauthorized'?401:400,{error:saved.error});
  return respond(res,200,{enrichment:saved.enrichment||snapshot});
 }
 if(b.action==='save_watchlist'){
 const w=b.watch;if(!w||!['ip','cidr','fingerprint','visitor','keyword'].includes(w.type)||typeof w.value!=='string'||!w.value.trim()||w.value.length>200||typeof w.reason!=='string'||w.reason.length>500||typeof w.is_active!=='boolean')return respond(res,400,{error:'invalid'});
 if(w.type==='ip'&&!require('node:net').isIP(w.value)||w.type==='cidr'&&!core.inCidr(w.value.split('/')[0],w.value)||w.type==='visitor'&&!core.uuid.test(w.value)||w.type==='fingerprint'&&!/^[a-f0-9]{64}$/i.test(w.value))return respond(res,400,{error:'invalid'});
 }
 const result=await store.rpc('audit_comment_admin',{p_action:b.action,p_token:token,p_params:params});
 if(result.error)return respond(res,result.error==='unauthorized'?401:400,{error:result.error});
 if(b.action==='export'){
  const record=result.record;if(!record)return respond(res,404,{error:'not_found'});
  record.timestamp_utc=record.created_at;record.timestamp_wib=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'long'}).format(new Date(record.created_at))+' WIB';
  if(b.format==='csv'){res.statusCode=200;res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('Content-Disposition',`attachment; filename="comment-${b.id}.csv"`);return res.end('\uFEFF'+Object.keys(record).map(core.csvCell).join(',')+'\r\n'+Object.values(record).map(core.csvCell).join(',')+'\r\n')}
 }
 return respond(res,200,result);
 }catch{return respond(res,503,{error:'unavailable'})}
 };}
function makeJobsHandler({env=process.env,store=createStore(env),fetcher=fetch,logger=console}={}){return async(req,res)=>{
 if(!env.CRON_SECRET||core.header(req,'authorization')!=='Bearer '+env.CRON_SECRET)return respond(res,401,{error:'unauthorized'});
 if(!['GET','POST'].includes(req.method))return respond(res,405,{error:'method'});
 try{const jobs=await store.rpc('audit_comment_jobs',{p_action:'claim',p_payload:{}});let processed=0;
 for(const job of jobs){const snapshot=await enrich(job.ip_address,env,fetcher);let alert='not_required';
 if(job.match_reasons?.length){logger.warn(JSON.stringify({event:'held_comment',comment_id:job.submission_id,invitation_id:job.invitation_id,name:job.name,ip:job.ip_address,time_wib:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'long'}).format(new Date(job.received_at)),isp:snapshot.isp??null,city:snapshot.city??null,match_reasons:job.match_reasons}));alert='server_log';
 if(env.AUDIT_ALERT_WEBHOOK_URL){try{const target=new URL(env.AUDIT_ALERT_WEBHOOK_URL);if(target.protocol!=='https:')throw Error('url');const r=await fetcher(target,{method:'POST',headers:{'Content-Type':'application/json',...(env.AUDIT_ALERT_WEBHOOK_TOKEN?{Authorization:'Bearer '+env.AUDIT_ALERT_WEBHOOK_TOKEN}:{})},body:JSON.stringify({time_wib:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'long'}).format(new Date(job.received_at)),invitation:job.invitation_id,name:job.name,ip:job.ip_address,isp:snapshot.isp??null,city:snapshot.city??null,reasons:job.match_reasons}),signal:AbortSignal.timeout(4000)});if(!r.ok)throw Error('alert');alert='sent'}catch{alert='failed'}}}
 await store.rpc('audit_comment_jobs',{p_action:'finish',p_payload:{id:job.submission_id,lease:job.lease,enrichment:snapshot,alert}});processed++;
 }
 const cleanup=await store.rpc('audit_comment_jobs',{p_action:'cleanup',p_payload:{}});return respond(res,200,{processed,cleanup});
 }catch{return respond(res,503,{error:'unavailable'})}
 };}
module.exports={makeCommentHandler,makeAdminHandler,makeJobsHandler,createStore,enrich};
