-- REVIEW ONLY. Apply to a staging copy first. No historical comments are removed.
begin;
do $$ begin
 if to_regclass('public.kokoh_jelita_rsvp') is null
 or to_regclass('kokoh_jelita_internal.submission_audit') is null
 or to_regclass('rexy_registry_private.admin_sessions') is null then
   raise exception 'Existing RSVP, audit and admin session schemas are required';
 end if;
end $$;
alter table public.kokoh_jelita_rsvp add column moderation_status text not null default 'published'
 check (moderation_status in ('published','held'));
alter table public.kokoh_jelita_rsvp add column deleted_at timestamptz;
update public.kokoh_jelita_rsvp set moderation_status='held' where is_hidden;
alter policy public_read_wishes on public.kokoh_jelita_rsvp
 using (not is_hidden and moderation_status='published' and deleted_at is null);

alter table kokoh_jelita_internal.submission_audit
 add column invitation_id text not null default 'kokoh-jelita',
 add column source_port integer check(source_port between 1 and 65535),
 add column source_port_status text,
 add column visitor_id uuid,
 add column session_id uuid,
 add column fingerprint_hash text check(fingerprint_hash ~ '^[a-f0-9]{64}$'),
 add column fingerprint_summary jsonb,
 add column gps jsonb check(gps is null or (jsonb_typeof(gps)='object' and gps->>'consent'='true' and gps->>'purpose'='guestbook_security' and gps->>'notice_version'='gps-v1')),
 add column client_hints jsonb,
 add column accept_language text,
 add column page_url text,
 add column guest_label text,
 add column match_reasons jsonb not null default '[]',
 add column enrichment jsonb,
 add column alert_status text not null default 'pending',
 add column job_state text not null default 'pending',
 add column job_lease uuid,
 add column job_next_at timestamptz not null default now(),
 add column job_attempts integer not null default 0,
 add column evidence_preserved boolean not null default false;
-- Existing hidden evidence is exempt from automatic cleanup. New watchlist hits
-- are also preserved until an authorized admin explicitly releases the hold.
update kokoh_jelita_internal.submission_audit a set evidence_preserved=true
 from public.kokoh_jelita_rsvp r where a.submission_id=r.id and r.is_hidden;
create index comment_audit_visitor on kokoh_jelita_internal.submission_audit(visitor_id,received_at);
create index comment_audit_fingerprint on kokoh_jelita_internal.submission_audit(fingerprint_hash,received_at);

create function kokoh_jelita_internal.normalize_keyword(s text) returns text
language sql immutable set search_path='' as $$ select trim(regexp_replace(lower(coalesce(s,'')),'\s+',' ','g')) $$;
create function kokoh_jelita_internal.valid_watch_value(t text,v text) returns boolean
language plpgsql immutable set search_path='' as $$ begin
 if length(v)>200 or trim(v)='' then return false; end if;
 if t='ip' then return masklen(v::inet) in (32,128) and position('/' in v)=0;
 elsif t='cidr' then return position('/' in v)>0 and (v::cidr is not null);
 elsif t='visitor' then return v::uuid is not null;
 elsif t='fingerprint' then return v ~ '^[a-f0-9]{64}$';
 elsif t='keyword' then return true; end if; return false;
 exception when others then return false;
end $$;
create table kokoh_jelita_internal.comment_watchlist(
 id uuid primary key default gen_random_uuid(),
 type text not null check(type in ('ip','cidr','fingerprint','visitor','keyword')),
 value text not null, reason text not null check(length(reason)<=500),
 is_active boolean not null default true,created_at timestamptz not null default now(),
 unique(type,value),check(kokoh_jelita_internal.valid_watch_value(type,value))
);
create table kokoh_jelita_internal.comment_admin_access(
 username text not null references rexy_registry_private.admin_accounts(username),
 invitation_id text not null check(invitation_id='kokoh-jelita'),primary key(username,invitation_id)
);
create table kokoh_jelita_internal.audit_runtime_settings(
 singleton boolean primary key default true check(singleton),enabled boolean not null default true
);
insert into kokoh_jelita_internal.audit_runtime_settings values(true,true);
alter table kokoh_jelita_internal.audit_runtime_settings enable row level security;
create table kokoh_jelita_internal.moderation_events(
 id bigint generated always as identity primary key,submission_id uuid not null,
 actor text not null,action text not null,created_at timestamptz not null default now()
);
alter table kokoh_jelita_internal.comment_watchlist enable row level security;
alter table kokoh_jelita_internal.comment_admin_access enable row level security;
alter table kokoh_jelita_internal.moderation_events enable row level security;
revoke all on all tables in schema kokoh_jelita_internal from public,anon,authenticated;
revoke all on all functions in schema kokoh_jelita_internal from public,anon,authenticated;
grant usage on schema kokoh_jelita_internal,rexy_registry_private to service_role;
grant select,insert,update,delete on kokoh_jelita_internal.submission_audit,
 kokoh_jelita_internal.comment_watchlist,kokoh_jelita_internal.moderation_events to service_role;
grant select on kokoh_jelita_internal.comment_admin_access,rexy_registry_private.admin_sessions to service_role;
grant select on kokoh_jelita_internal.audit_runtime_settings to service_role;
grant usage on sequence kokoh_jelita_internal.moderation_events_id_seq to service_role;
grant execute on function kokoh_jelita_internal.normalize_keyword(text),
 kokoh_jelita_internal.valid_watch_value(text,text) to service_role;
grant select,insert,update on public.kokoh_jelita_rsvp to service_role;
insert into kokoh_jelita_internal.comment_watchlist(type,value,reason) values
 ('ip','27.121.112.176','kasus teror customer 27 Des 2026'),
 ('cidr','27.121.112.0/24','kasus teror customer 27 Des 2026');
create function public.audit_comment_config() returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('enabled',enabled) from kokoh_jelita_internal.audit_runtime_settings where singleton
$$;
revoke all on function public.audit_comment_config() from public,anon,authenticated;
grant execute on function public.audit_comment_config() to service_role;

-- Only this trigger owns creation of the audit row, within the comment transaction.
create or replace function kokoh_jelita_internal.capture_submission()
returns trigger language plpgsql security definer set search_path='' as $$ begin
 if current_setting('daprita.audit_enabled',true)='false' then return new; end if;
 insert into kokoh_jelita_internal.submission_audit(submission_id) values(new.id);
 return new;
end $$;
revoke all on function kokoh_jelita_internal.capture_submission() from public,anon,authenticated;

create function public.audit_submit_comment(p_comment jsonb,p_meta jsonb,p_enabled boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 c public.kokoh_jelita_rsvp%rowtype;
 a kokoh_jelita_internal.submission_audit%rowtype;
 reasons jsonb := '[]';client_ip inet;fp text;visitor uuid;
begin
 if p_comment is null or jsonb_typeof(p_comment)<>'object' or length(p_comment::text)>12000
 or p_comment->>'id' is null or p_comment->>'name' is null or trim(p_comment->>'name')=''
 or length(p_comment->>'name')>100 or p_comment->>'message' is null
 or length(p_comment->>'message')>1500 or coalesce(p_comment->>'attendance','') not in ('Hadir','Belum dapat memastikan','Berhalangan hadir')
 or coalesce(p_comment->>'guests','') !~ '^\d{1,2}$'
 then return jsonb_build_object('error','invalid'); end if;
 if p_meta is null or length(p_meta::text)>16000 then return jsonb_build_object('error','invalid'); end if;
 if p_enabled then
  client_ip:=nullif(p_meta->>'ip','')::inet; visitor:=(p_meta->>'visitor_id')::uuid;
  fp:=case when p_meta#>>'{fingerprint,hash}' ~ '^[a-f0-9]{64}$' then p_meta#>>'{fingerprint,hash}' end;
  if visitor is null then return jsonb_build_object('error','invalid'); end if;
 end if;
 -- Serializes duplicate UUID submissions across concurrent requests.
 perform pg_advisory_xact_lock(hashtextextended(p_comment->>'id',0));
 select * into c from public.kokoh_jelita_rsvp where id=(p_comment->>'id')::uuid for update;
 if found then
  select * into a from kokoh_jelita_internal.submission_audit where submission_id=c.id;
  reasons:=coalesce(a.match_reasons,'[]');
  if c.name<>p_comment->>'name' or c.message<>p_comment->>'message' or c.attendance<>p_comment->>'attendance'
   or c.guests<>(p_comment->>'guests')::smallint or (p_enabled and a.visitor_id is distinct from visitor)
   then return jsonb_build_object('error','conflict'); end if;
 else
  if p_enabled then
   select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'type',w.type,'value',w.value,'reason',w.reason) order by w.created_at,w.id),'[]')
   into reasons from kokoh_jelita_internal.comment_watchlist w where w.is_active and case w.type
    when 'ip' then client_ip=w.value::inet
    when 'cidr' then client_ip <<= w.value::inet
    when 'fingerprint' then fp=w.value
    when 'visitor' then visitor=w.value::uuid
    when 'keyword' then position(kokoh_jelita_internal.normalize_keyword(w.value) in kokoh_jelita_internal.normalize_keyword(p_comment->>'message'))>0
    else false end;
  end if;
  perform set_config('daprita.audit_enabled',case when p_enabled then 'true' else 'false' end,true);
  insert into public.kokoh_jelita_rsvp(id,name,attendance,guests,message,is_hidden,moderation_status)
   values((p_comment->>'id')::uuid,p_comment->>'name',p_comment->>'attendance',(p_comment->>'guests')::smallint,
    p_comment->>'message',jsonb_array_length(reasons)>0,case when jsonb_array_length(reasons)>0 then 'held' else 'published' end)
   returning * into c;
  if p_enabled then
   update kokoh_jelita_internal.submission_audit set invitation_id='kokoh-jelita',
    ip_address=client_ip,ip_source=p_meta->>'ip_source',forwarded_for=null,source_port=null,
    source_port_status='not_exposed_by_vercel',visitor_id=visitor,session_id=(p_meta->>'session_id')::uuid,
    user_agent=left(p_meta->>'user_agent',1024),client_hints=p_meta->'client_hints',accept_language=left(p_meta->>'accept_language',256),
    referer_path=left(p_meta->>'referer_path',512),origin=left(p_meta->>'origin',512),request_id=left(p_meta->>'request_id',256),
    page_url=left(p_meta->>'page_url',512),guest_label=left(p_meta->>'guest_label',200),browser_id=nullif(p_meta->>'browser_id','')::uuid,
    fingerprint_hash=fp,fingerprint_summary=case when fp is not null then p_meta#>'{fingerprint,summary}' end,
    gps=case when p_meta#>>'{gps,consent}'='true' then p_meta->'gps' end,
    match_reasons=reasons,evidence_preserved=jsonb_array_length(reasons)>0
    where submission_id=c.id;
  end if;
 end if;
 return jsonb_build_object('comment',jsonb_build_object('id',c.id,'name',c.name,'attendance',c.attendance,'message',c.message,'created_at',c.created_at),
 'match_count',jsonb_array_length(reasons),'match_reasons',reasons);
end $$;
revoke all on function public.audit_submit_comment(jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.audit_submit_comment(jsonb,jsonb,boolean) to service_role;
-- Mandatory: closes the old anonymous insertion path; do not apply independently
-- of the reviewed same-origin frontend/API cutover.
revoke insert on public.kokoh_jelita_rsvp from anon,authenticated;

create function public.audit_comment_admin(p_action text,p_token text,p_params jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor text; result jsonb; item record;w jsonb;
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return jsonb_build_object('error','unauthorized'); end if;
 select s.username into actor from rexy_registry_private.admin_sessions s
 join kokoh_jelita_internal.comment_admin_access acl on acl.username=s.username and acl.invitation_id='kokoh-jelita'
 where s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and s.expires_at>now();
 if actor is null then return jsonb_build_object('error','unauthorized'); end if;
 if p_action='authorize' then return jsonb_build_object('ok',true); end if;
 if p_action in ('list','export') then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]') into result from (
   select r.*,a.received_at,a.invitation_id,a.ip_address,a.ip_source,a.source_port,a.source_port_status,
    a.user_agent,a.client_hints,a.accept_language,a.referer_path,a.page_url,a.guest_label,a.request_id,
    a.visitor_id,a.session_id,a.browser_id,a.fingerprint_hash,a.fingerprint_summary,a.gps,a.match_reasons,a.enrichment,
    a.alert_status,a.evidence_preserved
   from public.kokoh_jelita_rsvp r left join kokoh_jelita_internal.submission_audit a on a.submission_id=r.id
   where (p_action<>'export' or r.id=(p_params->>'id')::uuid)
    and (p_action='export' or coalesce(p_params->>'status','all')='all' or
     case when p_params->>'status'='deleted' then r.deleted_at is not null
      else r.moderation_status=p_params->>'status' and r.deleted_at is null end)
    and (p_action='export' or not coalesce((p_params->>'hits')::boolean,false) or jsonb_array_length(a.match_reasons)>0)
    and (p_action='export' or p_params->'before' is null or p_params->'before'='null'::jsonb or
      (r.created_at,r.id)<((p_params#>>'{before,created_at}')::timestamptz,(p_params#>>'{before,id}')::uuid))
   order by r.created_at desc,r.id desc limit 100
  ) x;
  if p_action='export' then return jsonb_build_object('record',result->0); end if;
  return jsonb_build_object('comments',result);
 elsif p_action in ('hold','publish','delete') then
  update public.kokoh_jelita_rsvp set is_hidden=(p_action<>'publish'),
   moderation_status=case when p_action='publish' then 'published' else 'held' end,
   deleted_at=case when p_action='delete' then clock_timestamp() else null end
   where id=(p_params->>'id')::uuid;
  if not found then return jsonb_build_object('error','not_found'); end if;
  if p_action<>'publish' then update kokoh_jelita_internal.submission_audit set evidence_preserved=true where submission_id=(p_params->>'id')::uuid; end if;
  insert into kokoh_jelita_internal.moderation_events(submission_id,actor,action) values((p_params->>'id')::uuid,actor,p_action);
  return jsonb_build_object('ok',true);
 elsif p_action='save_enrichment' then
  if jsonb_typeof(p_params->'snapshot')<>'object' or
   coalesce(p_params#>>'{snapshot,status}','') not in ('done','failed','skipped') or
   octet_length((p_params->'snapshot')::text)>4096 then return jsonb_build_object('error','invalid'); end if;
  update kokoh_jelita_internal.submission_audit set enrichment=
   case when enrichment->>'status'='done' then enrichment else p_params->'snapshot' end
   where submission_id=(p_params->>'id')::uuid returning enrichment into result;
  return jsonb_build_object('enrichment',result);
 elsif p_action='watchlist' then
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc),'[]') into result from kokoh_jelita_internal.comment_watchlist t;
  return jsonb_build_object('watchlist',result);
 elsif p_action='save_watchlist' then
  w:=p_params->'watch';
  if not kokoh_jelita_internal.valid_watch_value(w->>'type',w->>'value') then return jsonb_build_object('error','invalid'); end if;
  insert into kokoh_jelita_internal.comment_watchlist(type,value,reason,is_active)
   values(w->>'type',w->>'value',w->>'reason',(w->>'is_active')::boolean)
   on conflict(type,value) do update set reason=excluded.reason,is_active=excluded.is_active;
  return jsonb_build_object('ok',true);
 end if;
 return jsonb_build_object('error','invalid');
end $$;
revoke all on function public.audit_comment_admin(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.audit_comment_admin(text,text,jsonb) to service_role;

create function public.audit_comment_jobs(p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; removed integer;
begin
 if p_action='claim' then
  with selected as (
   select submission_id from kokoh_jelita_internal.submission_audit where job_attempts<3 and job_next_at<=now()
    and job_state in ('pending','leased') order by received_at for update skip locked limit 3
  ), leased as (
   update kokoh_jelita_internal.submission_audit a set job_state='leased',job_lease=gen_random_uuid(),job_next_at=now()+interval '5 minutes',job_attempts=job_attempts+1
   from selected s where s.submission_id=a.submission_id returning a.*
  ) select coalesce(jsonb_agg(jsonb_build_object('submission_id',l.submission_id,'lease',l.job_lease,'ip_address',host(l.ip_address),
    'received_at',l.received_at,'invitation_id',l.invitation_id,'name',r.name,'match_reasons',l.match_reasons)),'[]') into result
   from leased l join public.kokoh_jelita_rsvp r on r.id=l.submission_id;
  return result;
 elsif p_action='finish' then
  update kokoh_jelita_internal.submission_audit set enrichment=case when enrichment->>'status'='done' then enrichment else p_payload->'enrichment' end,alert_status=p_payload->>'alert',
   job_state=case when (p_payload#>>'{enrichment,status}'='failed' or p_payload->>'alert'='failed') and job_attempts<3 then 'pending' else 'done' end,
   job_next_at=now()+interval '15 minutes'
   where submission_id=(p_payload->>'id')::uuid and job_lease=(p_payload->>'lease')::uuid;
  return jsonb_build_object('ok',found);
 elsif p_action='cleanup' then
  delete from kokoh_jelita_internal.submission_audit where received_at<now()-interval '90 days' and not evidence_preserved;
  get diagnostics removed=row_count;
  delete from kokoh_jelita_internal.moderation_events e where e.created_at<now()-interval '90 days'
   and not exists(select 1 from kokoh_jelita_internal.submission_audit a where a.submission_id=e.submission_id and a.evidence_preserved);
  return jsonb_build_object('audit_rows_removed',removed);
 end if;
 return jsonb_build_object('error','invalid');
end $$;
revoke all on function public.audit_comment_jobs(text,jsonb) from public,anon,authenticated;
grant execute on function public.audit_comment_jobs(text,jsonb) to service_role;
commit;
