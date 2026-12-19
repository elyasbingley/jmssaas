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
  insert into public.inbox_messages(id,tenant_id,from_name,from_email,subject,body_text,status,parsed_job_suggestion,parsed_at)
  values(request_id,tenant,draft->>'client_name','BTS website',
    'Pending booking · ' || (draft->>'title') || ' · ' || (draft->>'suburb') || ' · ' || (draft->>'preference'),
    concat_ws(E'\n', 'Website request · Call to confirm before scheduling.',
      (draft->>'client_name') || ' · ' || (draft->>'client_phone'),
      (draft->>'address_line1') || ', ' || (draft->>'suburb') || ' NSW',
      draft->>'title',draft->>'description'),
    'needs_review',draft,now())
  on conflict(id) do nothing;
  if not found then return false; end if;
  for f in select * from jsonb_array_elements(files) loop
    insert into public.inbox_attachments(tenant_id,message_id,storage_path,file_name,mime_type,size_bytes)
    values(tenant,request_id,f->>'path',f->>'name','image/jpeg',(f->>'bytes')::integer);
  end loop;
  return true;
end
$$;
revoke all on function public.enqueue_bts_visit(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.enqueue_bts_visit(uuid,jsonb,jsonb) to service_role;
