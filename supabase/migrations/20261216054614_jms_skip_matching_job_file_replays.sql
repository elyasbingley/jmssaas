-- Older mobile clients replay immutable photo links with ON CONFLICT DO UPDATE.
-- Skip only an already visible match for the original signed-in uploader.
-- No UPDATE privilege or policy change. Preserve server timestamps and flags.
create function public.jms_skip_job_file_replay()
returns trigger
language plpgsql security invoker
set search_path = ''
as $$
begin
  if auth.uid() = new.uploaded_by and new.tenant_id = public.current_tenant_id()
     and exists (
       select 1 from public.job_files f
       where f.id = new.id and f.tenant_id = new.tenant_id
         and f.job_card_id = new.job_card_id and f.uploaded_by = new.uploaded_by
         and f.storage_path = new.storage_path and f.file_name = new.file_name
         and f.mime_type is not distinct from new.mime_type
         and f.size_bytes is not distinct from new.size_bytes
     )
  then
    return null;
  end if;
  return new;
end;
$$;

revoke execute on function public.jms_skip_job_file_replay() from public, anon, authenticated;

create trigger jms_skip_job_file_replay
before insert on public.job_files
for each row
when (current_user = 'authenticated')
execute function public.jms_skip_job_file_replay();
