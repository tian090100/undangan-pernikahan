begin;
create schema if not exists kokoh_jelita_internal;
revoke all on schema kokoh_jelita_internal from public, anon, authenticated;
create table kokoh_jelita_internal.submission_audit (
  submission_id uuid primary key references public.kokoh_jelita_rsvp(id),
  received_at timestamptz not null default clock_timestamp(),
  ip_address inet,
  ip_source text,
  forwarded_for text,
  user_agent text,
  origin text,
  referer_path text,
  request_id text
);
alter table kokoh_jelita_internal.submission_audit enable row level security;
revoke all on kokoh_jelita_internal.submission_audit from public, anon, authenticated;
create index submission_audit_ip_time on kokoh_jelita_internal.submission_audit(ip_address,received_at);
create function kokoh_jelita_internal.capture_submission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  h jsonb := coalesce(nullif(current_setting('request.headers',true),'')::jsonb,'{}'::jsonb);
  candidate text;
  source_name text;
  observed_ip inet;
begin
  candidate := nullif(trim(h->>'cf-connecting-ip'),'');
  source_name := 'cf-connecting-ip';
  if candidate is null then
    candidate := nullif(trim(split_part(h->>'x-forwarded-for',',',1)),'');
    source_name := 'x-forwarded-for';
  end if;
  if candidate is not null then
    begin observed_ip := candidate::inet;
    exception when invalid_text_representation then observed_ip := null;
    end;
  end if;
  insert into kokoh_jelita_internal.submission_audit
    (submission_id,ip_address,ip_source,forwarded_for,user_agent,origin,referer_path,request_id)
  values (new.id,observed_ip,case when observed_ip is not null then source_name end,
    left(h->>'x-forwarded-for',1024),left(h->>'user-agent',1024),left(h->>'origin',512),
    left(split_part(split_part(h->>'referer','?',1),'#',1),512),
    left(coalesce(h->>'x-request-id',h->>'cf-ray'),256));
  return new;
end;
$$;
revoke all on function kokoh_jelita_internal.capture_submission() from public,anon,authenticated;
create trigger capture_submission_metadata after insert on public.kokoh_jelita_rsvp
for each row execute function kokoh_jelita_internal.capture_submission();
commit;
