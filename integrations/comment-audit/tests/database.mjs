import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
const db=new PGlite({extensions:{pgcrypto}});
const read=name=>fs.readFile(new URL(name,import.meta.url),'utf8');
let checks=0;
function check(value,label){assert(value,label);checks++;console.log('PASS '+label)}
try{
await db.exec(`
create role anon;create role authenticated;create role service_role bypassrls;
create schema extensions;create extension pgcrypto with schema extensions;
grant usage on schema public,extensions to anon,authenticated,service_role;
create schema rexy_registry_private;grant usage on schema rexy_registry_private to service_role;
create table rexy_registry_private.bookings(gift text primary key,giver text,phone text,created_at timestamptz);
create table public.kokoh_jelita_rsvp(id uuid primary key default gen_random_uuid(),created_at timestamptz not null default now(),name varchar(100) not null,attendance varchar(40) not null,guests smallint not null,message varchar(1500) not null default '',is_hidden boolean not null default false);
alter table public.kokoh_jelita_rsvp enable row level security;
grant select,insert on public.kokoh_jelita_rsvp to anon,authenticated;
create policy public_read_wishes on public.kokoh_jelita_rsvp for select to anon,authenticated using(not is_hidden);
create policy public_submit_rsvp on public.kokoh_jelita_rsvp for insert to anon,authenticated with check(created_at between now()-interval '5 minutes' and now()+interval '1 minute');
`);
// The initial audit migration predates is_hidden; its dependencies are identical.
await db.exec(await read('../../../database/kokoh-jelita-submission-audit.sql'));
await db.exec(await read('../../../database/kokoh-jelita-browser-correlation.sql'));
await db.exec(await read('../../rexy-indah-gifts/admin-migration.sql'));
const legacy=crypto.randomUUID(),legacyHidden=crypto.randomUUID();
await db.query(`insert into public.kokoh_jelita_rsvp(id,name,attendance,guests,message,is_hidden) values($1,'Legacy fixture','Hadir',1,'Legacy message',false),($2,'Hidden fixture','Hadir',1,'Saved evidence',true)`,[legacy,legacyHidden]);
await db.exec(await read('../migration.sql'));
async function rpc(name,args){
 const specs={audit_submit_comment:['jsonb','jsonb','boolean'],audit_comment_admin:['text','text','jsonb'],audit_comment_jobs:['text','jsonb']};
 await db.exec('set role service_role');try{return(await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)+'::'+specs[name][i]).join(',')}) as value`,args.map((v,i)=>specs[name][i]==='jsonb'?JSON.stringify(v):v))).rows[0].value}finally{await db.exec('reset role')}
}
const makeComment=()=>({id:crypto.randomUUID(),name:'Fixture visitor',message:'Wishing you well',attendance:'Hadir',guests:2});
const visitor=crypto.randomUUID();const meta=()=>({ip:'192.0.2.1',ip_source:'vercel:x-forwarded-for',visitor_id:visitor,session_id:crypto.randomUUID(),page_url:'https://www.daprita.web.id/wedding/kokoh-jelita/',fingerprint:{hash:'a'.repeat(64),summary:{screen:'390x844',viewport:'390x844',timezone:'Asia/Jakarta',language:'id-ID',platform:'iPhone'}}});
const normal=makeComment(),held=makeComment();const n=await rpc('audit_submit_comment',[normal,meta(),true]);const h=await rpc('audit_submit_comment',[held,{...meta(),ip:'27.121.112.176'},true]);
check(!n.error&&n.match_count===0,'normal comment saved');check(h.match_count===2,'exact IP and CIDR matched atomically');
check(JSON.stringify(Object.keys(n.comment))===JSON.stringify(Object.keys(h.comment)),'published and held public response keys identical');
await db.exec('set role anon');const visible=(await db.query('select id from public.kokoh_jelita_rsvp')).rows.map(r=>r.id);await db.exec('reset role');
check(visible.includes(normal.id)&&!visible.includes(held.id)&&visible.includes(legacy)&&!visible.includes(legacyHidden),'RLS keeps normal and legacy published; hides held and historical evidence');
const retry=await rpc('audit_submit_comment',[held,{...meta(),ip:'27.121.112.176'},true]);check(retry.comment.id===held.id,'held retry remains idempotent');
const spoof=await rpc('audit_submit_comment',[held,{...meta(),visitor_id:crypto.randomUUID()},true]);check(spoof.error==='conflict','different visitor cannot reuse comment ID');
check((await db.query('select count(*)::int as n from kokoh_jelita_internal.submission_audit where submission_id=$1',[held.id])).rows[0].n===1,'one audit row per comment');
let denied=false;await db.exec('set role anon');try{await db.query('select public.audit_comment_admin($1,$2,$3)',['list','a'.repeat(64),'{}'])}catch{denied=true}finally{await db.exec('reset role')};check(denied,'anonymous role cannot execute audit RPC');
denied=false;await db.exec('set role anon');try{await db.query(`insert into public.kokoh_jelita_rsvp(name,attendance,guests) values('Bypass fixture','Hadir',1)`)}catch{denied=true}finally{await db.exec('reset role')};check(denied,'legacy direct insert bypass closed');
const bad=await rpc('audit_comment_admin',['list','f'.repeat(64),{}]);check(bad.error==='unauthorized','unknown admin session denied');
const token='b'.repeat(64);await db.query(`insert into rexy_registry_private.admin_accounts(username,password_hash) values('audit-fixture',extensions.crypt('fixture-only',extensions.gen_salt('bf',4)));
`);
await db.query(`insert into rexy_registry_private.admin_sessions values(encode(extensions.digest($1,'sha256'),'hex'),'audit-fixture',now()+interval '1 hour')`,[token]);
const noAcl=await rpc('audit_comment_admin',['list',token,{}]);check(noAcl.error==='unauthorized','gift admin without explicit comment ACL denied');
await db.exec(`insert into kokoh_jelita_internal.comment_admin_access values('audit-fixture','kokoh-jelita')`);
const list=await rpc('audit_comment_admin',['list',token,{status:'held',hits:true}]);check(list.comments.length===1&&list.comments[0].id===held.id,'admin held/hit filters work');
await rpc('audit_comment_admin',['delete',token,{id:normal.id}]);
check((await db.query('select deleted_at is not null as deleted from public.kokoh_jelita_rsvp where id=$1',[normal.id])).rows[0].deleted,'admin delete is soft-delete');
const exported=await rpc('audit_comment_admin',['export',token,{id:normal.id}]);check(exported.record.message===normal.message&&exported.record.visitor_id===visitor,'soft-deleted evidence and metadata remain exportable');
await rpc('audit_comment_admin',['save_watchlist',token,{watch:{type:'keyword',value:'bad   phrase',reason:'fixture',is_active:true}}]);
const keyword=await rpc('audit_submit_comment',[{...makeComment(),message:'A BAD\n PHRASE for testing'},meta(),true]);check(keyword.match_count===1,'SQL keyword normalization matches case and whitespace');
for(const [type,value]of [['visitor',visitor],['fingerprint','a'.repeat(64)]])await rpc('audit_comment_admin',['save_watchlist',token,{watch:{type,value,reason:'fixture',is_active:true}}]);
const correlated=await rpc('audit_submit_comment',[makeComment(),meta(),true]);check(correlated.match_count===2,'visitor and fingerprint matches work');
const disabled=makeComment();await rpc('audit_submit_comment',[disabled,{},false]);check((await db.query('select count(*)::int as n from kokoh_jelita_internal.submission_audit where submission_id=$1',[disabled.id])).rows[0].n===0,'disabled feature saves comment without new audit row');
const jobs=await rpc('audit_comment_jobs',['claim',{}]);check(jobs.length>0&&jobs.every(j=>j.lease),'outbox jobs claim with leases');
await rpc('audit_comment_jobs',['finish',{id:jobs[0].submission_id,lease:jobs[0].lease,enrichment:{status:'failed'},alert:'server_log'}]);
check((await db.query('select job_state from kokoh_jelita_internal.submission_audit where submission_id=$1',[jobs[0].submission_id])).rows[0].job_state==='pending','failed enrichment queues retry without affecting comment');
await db.query(`update kokoh_jelita_internal.submission_audit set received_at=now()-interval '91 days' where submission_id in ($1,$2)`,[held.id,legacy]);
const cleanup=await rpc('audit_comment_jobs',['cleanup',{}]);check(cleanup.audit_rows_removed>=1,'90-day non-evidence audits cleaned');
check((await db.query('select count(*)::int as n from kokoh_jelita_internal.submission_audit where submission_id=$1',[held.id])).rows[0].n===1,'held case evidence survives retention cleanup');
const snapshot={status:'done',provider:'ipwhois',snapshot_at:new Date().toISOString(),city:'Fixture city',isp:'Fixture ISP',asn:64500};
const gpsComment=makeComment(),gpsData={consent:true,purpose:'guestbook_security',notice_version:'gps-v1',latitude:0,longitude:0,accuracy_m:50,captured_at:new Date().toISOString(),source:'browser_geolocation'};
const gpsResult=await rpc('audit_submit_comment',[gpsComment,{...meta(),gps:gpsData},true]);
check(gpsResult.comment.gps===undefined,'consented GPS never appears in public acknowledgement');
check((await rpc('audit_comment_admin',['export',token,{id:gpsComment.id}])).record.gps.latitude===0,'admin evidence includes explicitly consented GPS');
check((await rpc('audit_comment_admin',['export',token,{id:held.id}])).record.gps===null,'historical comment without GPS remains null');
const enriched=await rpc('audit_comment_admin',['save_enrichment',token,{id:held.id,snapshot}]);
check(enriched.enrichment.city==='Fixture city','authenticated enrichment snapshot stored privately');
await rpc('audit_comment_admin',['save_enrichment',token,{id:held.id,snapshot:{status:'failed'}}]);
check((await rpc('audit_comment_admin',['export',token,{id:held.id}])).record.enrichment.city==='Fixture city','successful evidence snapshot survives later lookup failure');
check((await rpc('audit_comment_admin',['save_enrichment','f'.repeat(64),{id:held.id,snapshot}])).error==='unauthorized','enrichment snapshot rejects unauthorized session');
check((await rpc('audit_comment_admin',['save_enrichment',token,{id:held.id,snapshot:{status:'arbitrary'}}])).error==='invalid','invalid enrichment status rejected');
await db.query(`update rexy_registry_private.admin_sessions set expires_at=now()-interval '1 second'`);
check((await rpc('audit_comment_admin',['export',token,{id:held.id}])).error==='unauthorized','expired session cannot export');
console.log(`Database migration and ${checks} integration assertions passed against isolated PostgreSQL (PGlite).`);
}finally{await db.close()}
