create table public.bts_upload_batches(
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 files jsonb not null,
 message_id uuid unique
);
alter table public.bts_upload_batches enable row level security;
revoke all on public.bts_upload_batches from public,anon,authenticated;
grant select,insert,update,delete on public.bts_upload_batches to service_role;

-- Only the authenticated website adapter may enqueue a request.
create or replace function public.enqueue_bts_visit(
  request_id uuid, draft jsonb, files jsonb
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  tenant constant uuid := '00000000-0000-0000-0000-000000000001';
  f jsonb;
begin
  if nullif(draft->>'batch','') is not null then
    update public.bts_upload_batches set message_id=request_id
      where id=(draft->>'batch')::uuid and message_id is null and created_at>now()-interval '2 hours';
    if not found then
      if exists(select 1 from public.bts_upload_batches where message_id=request_id) then return false; end if;
      raise exception 'Batch unavailable';
    end if;
  end if;
  insert into public.inbox_messages(id,tenant_id,from_name,from_email,subject,body_text,status,parsed_job_suggestion,parsed_at)
  values(request_id,tenant,draft->>'client_name','BTS website',
    case draft->>'source' when 'bts_warranty' then 'Warranty claim · ' when 'bts_enquiry' then 'Website enquiry · ' else 'Pending booking · ' end || (draft->>'title') || ' · ' || (draft->>'suburb') || coalesce(' · ' || (draft->>'preference'),''),
    concat_ws(E'\n', case when draft->>'source'='bts_booking' then 'Website request · Call to confirm before scheduling.' else 'Website request · Review and contact customer.' end,
      (draft->>'client_name') || ' · ' || (draft->>'client_phone'),
      (draft->>'address_line1') || ', ' || (draft->>'suburb') || ' NSW',
      draft->>'title',draft->>'description'),
    'needs_review',draft,now())
  on conflict(id) do nothing;
  if not found then return false; end if;
  for f in select * from jsonb_array_elements(files) loop
    insert into public.inbox_attachments(tenant_id,message_id,storage_path,file_name,mime_type,size_bytes)
    values(tenant,request_id,f->>'path',f->>'name',coalesce(f->>'mime','image/jpeg'),(f->>'bytes')::integer);
  end loop;
  return true;
end
$$;
revoke all on function public.enqueue_bts_visit(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.enqueue_bts_visit(uuid,jsonb,jsonb) to service_role;
