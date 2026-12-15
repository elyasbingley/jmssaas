-- JMS dashboard check. Run the WHOLE file in a new SQL Editor tab.
-- First run leaves no changes. For installation only, replace the final
-- ROLLBACK; statement with COMMIT; and run the whole file once more.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

-- Online only. One private approval per job. No automatic website writes.
create table public.case_study_approvals (
  job_card_id uuid primary key references public.job_cards(id) on delete cascade,
  id uuid not null unique default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id(),
  approved_by uuid not null default auth.uid(),
  approved_at timestamptz not null default now(),
  draft jsonb check (octet_length(draft::text) < 32000)
);
alter table public.case_study_approvals enable row level security;
revoke all on public.case_study_approvals from anon, authenticated;
grant select, delete, insert(job_card_id), update(draft) on public.case_study_approvals to authenticated;

create policy "admin approval of closed jobs" on public.case_study_approvals
for all to authenticated
using (tenant_id = public.current_tenant_id() and public.is_admin())
with check (
  tenant_id = public.current_tenant_id() and public.is_admin()
  and exists (
    select 1 from public.job_cards j
    join public.job_lifecycle_stages s on s.id = j.lifecycle_stage_id and s.tenant_id = j.tenant_id
    where j.id = case_study_approvals.job_card_id
      and j.tenant_id = public.current_tenant_id() and s.is_closed
  )
);

create function public.clear_reopened_case_study() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'job_cards' then
    if not exists (select 1 from public.job_lifecycle_stages where id = new.lifecycle_stage_id and is_closed) then
      delete from public.case_study_approvals where job_card_id = new.id;
    end if;
  else
    delete from public.case_study_approvals a using public.job_cards j
      where a.job_card_id = j.id and j.lifecycle_stage_id = new.id;
  end if;
  return new;
end;
$$;
revoke execute on function public.clear_reopened_case_study() from public;
create trigger clear_reopened_job after update of lifecycle_stage_id on public.job_cards
for each row when (old.lifecycle_stage_id is distinct from new.lifecycle_stage_id)
execute function public.clear_reopened_case_study();
create trigger clear_reopened_stage after update of is_closed on public.job_lifecycle_stages
for each row when (old.is_closed and not new.is_closed)
execute function public.clear_reopened_case_study();

-- Verify the expected columns and return types without accessing customer rows.
DO $check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc
    WHERE oid = 'public.current_tenant_id()'::regprocedure AND prorettype = 'uuid'::regtype
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc
    WHERE oid = 'public.is_admin()'::regprocedure AND prorettype = 'boolean'::regtype
  ) THEN
    RAISE EXCEPTION 'Unexpected JMS helper function types';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.case_study_approvals'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Approval row security is disabled';
  END IF;
END;
$check$;

ROLLBACK;

SELECT to_regclass('public.case_study_approvals') AS approvals_after_run;
