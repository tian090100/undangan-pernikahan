begin;
alter table kokoh_jelita_internal.submission_audit add column browser_id uuid;
create index submission_audit_browser_time on kokoh_jelita_internal.submission_audit(browser_id,received_at);
create or replace function kokoh_jelita_internal.capture_submission()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  h jsonb := coalesce(nullif(current_setting('request.headers',true),'')::jsonb,'{}'::jsonb);
  candidate text;
  source_name text;
  observed_ip inet;
  browser_text text := substring(h->>'x-client-info' from '^kokoh-jelita/1 browser=([0-9a-fA-F-]{36})$');
  browser_uuid uuid;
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
  begin browser_uuid := browser_text::uuid;
  exception when invalid_text_representation then browser_uuid := null;
  end;
  insert into kokoh_jelita_internal.submission_audit
    (submission_id,ip_address,ip_source,forwarded_for,user_agent,origin,referer_path,request_id,browser_id)
  values (new.id,observed_ip,case when observed_ip is not null then source_name end,
    left(h->>'x-forwarded-for',1024),left(h->>'user-agent',1024),left(h->>'origin',512),
    left(split_part(split_part(h->>'referer','?',1),'#',1),512),
    left(coalesce(h->>'x-request-id',h->>'cf-ray'),256),browser_uuid);
  return new;
end;
$$;

commit;
