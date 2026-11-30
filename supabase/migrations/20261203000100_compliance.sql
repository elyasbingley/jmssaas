-- Compliance: the company's certificates, insurances and licences, each
-- staff member's tickets and licences, and vehicle and equipment due dates,
-- in one place, with alerts before anything expires (see COMPLIANCE.md).
--
-- Who sees what:
--   * company, vehicle and equipment documents: everyone in the company can
--     read them (a tech can show the certificate of currency on site);
--     admins add and change them.
--   * staff documents: admins see everyone's; each person sees, adds and
--     updates their own (from the phone, offline too).
-- Subcontractor documents stay in subcontractor_compliance_docs.
--
-- Alerts: process-follow-ups (every 5 minutes) calls compliance_alerts_claim()
-- and tells the admins and, for a staff document, its owner: 60, 30 and 7
-- days before it expires, and once it has expired. last_alert_stage stops an
-- alert going twice and resets when the expiry date changes.

-- ---------------------------------------------------------------------------
-- 1. Documents
-- ---------------------------------------------------------------------------
create table public.compliance_documents (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  category          text not null check (category in ('company', 'staff', 'vehicle', 'equipment')),
  -- staff documents: whose they are
  profile_id        uuid references public.profiles (id) on delete cascade,
  -- vehicle and equipment documents: which one ("Hilux XYZ-12A", "Harness 2")
  subject           text,
  -- a preset key from @jmssaas/shared COMPLIANCE_DOC_TYPES, or 'other'
  doc_type          text not null default 'other' check (doc_type ~ '^[a-z0-9_]{1,40}$'),
  title             text not null check (char_length(title) between 1 and 200),
  reference_number  text,                -- policy, licence or rego number
  issuer            text,                -- insurer or issuing authority
  cover_amount      text,                -- e.g. "$20M" for an insurance
  issue_date        date,
  expiry_date       date,                -- null: doesn't expire
  notes             text,
  last_alert_stage  smallint check (last_alert_stage in (60, 30, 7, 0)),
  -- set when it's renewed (replaced_by is the new one) or no longer needed
  archived_at       timestamptz,
  replaced_by       uuid references public.compliance_documents (id) on delete set null,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check ((category = 'staff') = (profile_id is not null)),
  check (category not in ('vehicle', 'equipment') or nullif(trim(subject), '') is not null)
);

create index compliance_documents_tenant_expiry_idx on public.compliance_documents (tenant_id, expiry_date) where archived_at is null;
create index compliance_documents_profile_idx on public.compliance_documents (profile_id) where profile_id is not null;

create trigger set_compliance_documents_updated_at
  before update on public.compliance_documents
  for each row execute function public.set_updated_at();

-- A new expiry date (a renewal typed over the old one) starts the alerts
-- again.
create or replace function public.compliance_reset_alerts()
returns trigger
language plpgsql
as $$
begin
  if new.expiry_date is distinct from old.expiry_date then
    new.last_alert_stage := null;
  end if;
  return new;
end;
$$;

create trigger compliance_documents_reset_alerts
  before update of expiry_date on public.compliance_documents
  for each row execute function public.compliance_reset_alerts();

-- ---------------------------------------------------------------------------
-- 2. Files (the certificate itself: a PDF, or photos of a card)
-- ---------------------------------------------------------------------------
-- Stored in the job-files bucket under <tenant>/compliance-<document id>/,
-- like asset and leak check photos, so the phone's attachment queue can
-- keep them offline. category and profile_id are copied from the document
-- (by the trigger below) so the PowerSync sync rules can pick them without
-- a join.
create table public.compliance_files (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete cascade,
  document_id   uuid not null references public.compliance_documents (id) on delete cascade,
  category      text not null default 'company',
  profile_id    uuid references public.profiles (id) on delete cascade,
  storage_path  text not null,
  file_name     text not null,
  mime_type     text,
  size_bytes    bigint,
  uploaded_by   uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);

create index compliance_files_document_idx on public.compliance_files (document_id);

create or replace function public.compliance_files_copy_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select d.category, d.profile_id, d.tenant_id into new.category, new.profile_id, new.tenant_id
  from public.compliance_documents d where d.id = new.document_id;
  return new;
end;
$$;

create trigger compliance_files_copy_owner
  before insert or update of document_id on public.compliance_files
  for each row execute function public.compliance_files_copy_owner();

-- If a document moves between people or categories, its files follow.
create or replace function public.compliance_documents_sync_files()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.category is distinct from old.category or new.profile_id is distinct from old.profile_id then
    update public.compliance_files set category = new.category, profile_id = new.profile_id where document_id = new.id;
  end if;
  return new;
end;
$$;

create trigger compliance_documents_sync_files
  after update of category, profile_id on public.compliance_documents
  for each row execute function public.compliance_documents_sync_files();

-- ---------------------------------------------------------------------------
-- 3. Documents sent to a builder or client (compliance-send function)
-- ---------------------------------------------------------------------------
create table public.compliance_shares (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  document_ids     uuid[] not null,
  document_titles  text[] not null default '{}',   -- as they were when sent
  recipient_name   text,
  recipient_email  text not null,
  client_id        uuid references public.clients (id) on delete set null,
  message          text,
  status           text not null default 'sent' check (status in ('sent', 'failed')),
  error            text,
  sent_by          uuid references public.profiles (id) on delete set null,
  sent_at          timestamptz not null default now()
);

create index compliance_shares_tenant_sent_idx on public.compliance_shares (tenant_id, sent_at desc);

-- ---------------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------------
alter table public.compliance_documents enable row level security;
alter table public.compliance_files     enable row level security;
alter table public.compliance_shares    enable row level security;

create policy "compliance_documents: read" on public.compliance_documents
  for select using (
    tenant_id = public.current_tenant_id()
    and (public.is_admin() or category <> 'staff' or profile_id = auth.uid())
  );
create policy "compliance_documents: insert" on public.compliance_documents
  for insert with check (
    tenant_id = public.current_tenant_id()
    and (public.is_admin() or (category = 'staff' and profile_id = auth.uid()))
  );
create policy "compliance_documents: update" on public.compliance_documents
  for update
  using (tenant_id = public.current_tenant_id() and (public.is_admin() or (category = 'staff' and profile_id = auth.uid())))
  with check (tenant_id = public.current_tenant_id() and (public.is_admin() or (category = 'staff' and profile_id = auth.uid())));
create policy "compliance_documents: admin delete" on public.compliance_documents
  for delete using (tenant_id = public.current_tenant_id() and public.is_admin());

-- Files follow their document (the subquery runs under the caller's RLS).
create policy "compliance_files: read" on public.compliance_files
  for select using (
    tenant_id = public.current_tenant_id()
    and exists (select 1 from public.compliance_documents d where d.id = document_id)
  );
create policy "compliance_files: insert" on public.compliance_files
  for insert with check (
    exists (
      select 1 from public.compliance_documents d
      where d.id = document_id
        and d.tenant_id = public.current_tenant_id()
        and (public.is_admin() or (d.category = 'staff' and d.profile_id = auth.uid()))
    )
  );
create policy "compliance_files: delete" on public.compliance_files
  for delete using (
    tenant_id = public.current_tenant_id()
    and (public.is_admin() or (uploaded_by = auth.uid() and profile_id = auth.uid()))
  );

create policy "compliance_shares: admin" on public.compliance_shares
  for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.is_admin())
  with check (tenant_id = public.current_tenant_id() and public.is_admin());

-- Storage: <tenant>/compliance-<document id>/<file> in job-files. Reading
-- and uploading follow the document's own rules; deleting is the existing
-- "job-files: admin deletes" policy.
create policy "job-files: read compliance files" on storage.objects
  for select using (
    bucket_id = 'job-files'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
    and (storage.foldername(name))[2] like 'compliance-%'
    and exists (
      select 1 from public.compliance_documents d
      where d.id::text = substring((storage.foldername(name))[2] from 12)
        and d.tenant_id = public.current_tenant_id()
        and (public.is_admin() or d.category <> 'staff' or d.profile_id = auth.uid())
    )
  );
create policy "job-files: upload compliance files" on storage.objects
  for insert with check (
    bucket_id = 'job-files'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
    and (storage.foldername(name))[2] like 'compliance-%'
    and exists (
      select 1 from public.compliance_documents d
      where d.id::text = substring((storage.foldername(name))[2] from 12)
        and d.tenant_id = public.current_tenant_id()
        and (public.is_admin() or (d.category = 'staff' and d.profile_id = auth.uid()))
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Alerts
-- ---------------------------------------------------------------------------
-- Marks and returns the documents that are due an alert now: the nearest
-- stage reached (60, 30 or 7 days left, or 0 once expired) that hasn't been
-- sent. A document added with 5 days left gets the 7-day alert only.
-- Only between 8am and 6pm Sydney time, so alerts don't arrive overnight.
-- Called by process-follow-ups with the service role (p_now is for tests).
create or replace function public.compliance_alerts_claim(p_now timestamptz default now())
returns table (
  id uuid,
  tenant_id uuid,
  category text,
  profile_id uuid,
  subject text,
  title text,
  expiry_date date,
  stage smallint,
  days_left integer
)
language sql
security definer
set search_path = public
as $$
  with today as (
    select (p_now at time zone 'Australia/Sydney')::date as d,
           extract(hour from p_now at time zone 'Australia/Sydney') as h
  ),
  due as (
    select c.id,
           (c.expiry_date - t.d)::integer as days_left,
           (case
              when c.expiry_date < t.d then 0
              when c.expiry_date - t.d <= 7 then 7
              when c.expiry_date - t.d <= 30 then 30
              when c.expiry_date - t.d <= 60 then 60
            end)::smallint as stage
    from public.compliance_documents c, today t
    where c.archived_at is null
      and c.expiry_date is not null
      and c.expiry_date - t.d <= 60
      and t.h >= 8 and t.h < 18
  )
  update public.compliance_documents c
     set last_alert_stage = due.stage
    from due
   where c.id = due.id
     and (c.last_alert_stage is null or due.stage < c.last_alert_stage)
  returning c.id, c.tenant_id, c.category, c.profile_id, c.subject, c.title, c.expiry_date, due.stage, due.days_left;
$$;

revoke all on function public.compliance_alerts_claim(timestamptz) from public, anon, authenticated;
grant execute on function public.compliance_alerts_claim(timestamptz) to service_role;
