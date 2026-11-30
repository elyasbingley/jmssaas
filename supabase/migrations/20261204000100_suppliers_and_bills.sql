-- Suppliers, supplier price lists and supplier bills (see SUPPLIERS_AND_BILLS.md).
--
-- * Suppliers: the existing inventory_suppliers list (Inventory already uses
--   it) gains contact details, the addresses their bills are emailed from,
--   their Xero contact and the remembered price list column layout, so
--   there's one supplier list for stock, price lists and bills.
-- * Price lists: each upload (CSV, Excel or PDF, turned into rows on the
--   desktop) is applied with supplier_price_list_apply(): supplier_items is
--   brought up to date, and every price book item or material line linked to
--   a changed item gets the new cost. Prices are worked out from cost and
--   markup when they're used, so the markup stays as it was.
-- * Bills: supplier_bills and their lines, each line costed to a job, read
--   by Claude from a PDF or photo (supplier-bill-read), from an upload, the
--   phone or an email to <inbox address>-bills@. Approved bills count as the
--   job's material cost and can be sent to Xero as a bill.
--
-- Everything is admin-only, except that the phone's "snap a supplier bill"
-- goes through the supplier-bill-read function (service role).

-- ---------------------------------------------------------------------------
-- 1. Suppliers
-- ---------------------------------------------------------------------------
alter table public.inventory_suppliers
  add column email                  text,
  add column phone                  text,
  add column account_number         text,       -- your account number with them
  add column abn                    text,
  add column website                text,
  add column notes                  text,
  -- bills emailed from these addresses are matched to this supplier
  add column bill_from_emails       text[] not null default '{}',
  -- the Xero account a bill's lines go to (else the company default)
  add column xero_account_code      text,
  add column xero_contact_id        text,
  -- the price list's columns, remembered from the last upload:
  -- {"code": "Item No", "description": "Description", "unit": "UOM", "cost": "Nett Price", "header_row": 1}
  add column price_list_columns     jsonb,
  add column price_list_updated_at  timestamptz,
  add column is_active              boolean not null default true;

-- ---------------------------------------------------------------------------
-- 2. Supplier items (the supplier's catalogue, from their price lists)
-- ---------------------------------------------------------------------------
create table public.supplier_price_lists (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants (id) on delete cascade,
  supplier_id         uuid not null references public.inventory_suppliers (id) on delete cascade,
  storage_path        text,                 -- the uploaded file (job-files bucket)
  file_name           text,
  effective_date      date,
  row_count           integer not null default 0,
  new_count           integer not null default 0,
  changed_count       integer not null default 0,
  unchanged_count     integer not null default 0,
  discontinued_count  integer not null default 0,
  price_book_updates  integer not null default 0,
  uploaded_by         uuid references public.profiles (id) on delete set null,
  uploaded_at         timestamptz not null default now()
);

create index supplier_price_lists_supplier_idx on public.supplier_price_lists (supplier_id, uploaded_at desc);

create table public.supplier_items (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants (id) on delete cascade,
  supplier_id          uuid not null references public.inventory_suppliers (id) on delete cascade,
  code                 text not null check (char_length(code) between 1 and 80),
  description          text not null,
  unit                 text,
  cost_cents           bigint not null check (cost_cents >= 0),   -- ex GST
  previous_cost_cents  bigint,
  cost_changed_at      timestamptz,
  discontinued_at      timestamptz,          -- missing from the latest full list
  last_price_list_id   uuid references public.supplier_price_lists (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (supplier_id, code)
);

create index supplier_items_tenant_idx on public.supplier_items (tenant_id);

create trigger set_supplier_items_updated_at
  before update on public.supplier_items
  for each row execute function public.set_updated_at();

-- Links: a price book item (its material cost) or a material line on an
-- itemised price book item or variation follows a supplier item's cost.
-- supplier_qty converts the supplier's unit to yours: e.g. 6 when the
-- supplier sells per metre and your item is a 6m length, 0.1 when they sell
-- a box of 10 and you use one.
alter table public.price_book_items
  add column supplier_item_id uuid references public.supplier_items (id) on delete set null,
  add column supplier_qty     numeric(12, 4) not null default 1 check (supplier_qty > 0);
alter table public.price_book_item_materials
  add column supplier_item_id uuid references public.supplier_items (id) on delete set null,
  add column supplier_qty     numeric(12, 4) not null default 1 check (supplier_qty > 0);
alter table public.price_book_item_variation_materials
  add column supplier_item_id uuid references public.supplier_items (id) on delete set null,
  add column supplier_qty     numeric(12, 4) not null default 1 check (supplier_qty > 0);

create index price_book_items_supplier_item_idx on public.price_book_items (supplier_item_id) where supplier_item_id is not null;
create index price_book_item_materials_supplier_item_idx on public.price_book_item_materials (supplier_item_id) where supplier_item_id is not null;
create index price_book_item_variation_materials_supplier_item_idx on public.price_book_item_variation_materials (supplier_item_id) where supplier_item_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Applying a price list
-- ---------------------------------------------------------------------------
-- p_rows: [{"code", "description", "unit", "cost_cents"}] (ex GST), already
-- read from the file and checked on the desktop. p_full_list: the file is
-- the supplier's whole range, so items missing from it are marked
-- discontinued (a partial list, e.g. one category, leaves them alone).
-- Returns the counts, which are also kept on the price list row.
create or replace function public.supplier_price_list_apply(
  p_supplier_id uuid,
  p_rows jsonb,
  p_full_list boolean default true,
  p_storage_path text default null,
  p_file_name text default null,
  p_effective_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant uuid;
  v_list uuid;
  v_new int := 0;
  v_changed int := 0;
  v_unchanged int := 0;
  v_discontinued int := 0;
  v_pb int := 0;
  v_n int;
begin
  select tenant_id into v_tenant from public.inventory_suppliers where id = p_supplier_id;
  if v_tenant is null or v_tenant <> public.current_tenant_id() or not public.is_admin() then
    raise exception 'not allowed';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'the price list has no rows';
  end if;

  insert into public.supplier_price_lists (tenant_id, supplier_id, storage_path, file_name, effective_date, uploaded_by)
  values (v_tenant, p_supplier_id, p_storage_path, p_file_name, p_effective_date, auth.uid())
  returning id into v_list;

  -- The rows, cleaned: one per code (the last one wins), valid costs only.
  drop table if exists _rows;
  drop table if exists _changed;
  create temp table _rows on commit drop as
  select distinct on (code) code, description, unit, cost_cents
  from (
    select trim(r->>'code') as code,
           coalesce(nullif(trim(r->>'description'), ''), trim(r->>'code')) as description,
           nullif(trim(r->>'unit'), '') as unit,
           round((r->>'cost_cents')::numeric)::bigint as cost_cents,
           ord
    from jsonb_array_elements(p_rows) with ordinality as t(r, ord)
    where nullif(trim(r->>'code'), '') is not null
      and (r->>'cost_cents') ~ '^\d+(\.\d+)?$'
  ) x
  order by code, ord desc;

  select count(*) into v_n from _rows;
  if v_n = 0 then
    raise exception 'none of the rows had a code and a price';
  end if;

  select count(*) into v_new from _rows r where not exists (select 1 from public.supplier_items s where s.supplier_id = p_supplier_id and s.code = r.code);
  select count(*) into v_changed from _rows r join public.supplier_items s on s.supplier_id = p_supplier_id and s.code = r.code where s.cost_cents <> r.cost_cents;
  v_unchanged := v_n - v_new - v_changed;

  -- Price book links to follow afterwards: the items whose cost changes.
  create temp table _changed on commit drop as
  select s.id from _rows r join public.supplier_items s on s.supplier_id = p_supplier_id and s.code = r.code where s.cost_cents <> r.cost_cents;

  insert into public.supplier_items (tenant_id, supplier_id, code, description, unit, cost_cents, last_price_list_id)
  select v_tenant, p_supplier_id, r.code, r.description, r.unit, r.cost_cents, v_list from _rows r
  on conflict (supplier_id, code) do update set
    description = excluded.description,
    unit = coalesce(excluded.unit, supplier_items.unit),
    previous_cost_cents = case when supplier_items.cost_cents <> excluded.cost_cents then supplier_items.cost_cents else supplier_items.previous_cost_cents end,
    cost_changed_at = case when supplier_items.cost_cents <> excluded.cost_cents then now() else supplier_items.cost_changed_at end,
    cost_cents = excluded.cost_cents,
    discontinued_at = null,
    last_price_list_id = v_list;

  if p_full_list then
    update public.supplier_items s set discontinued_at = now()
    where s.supplier_id = p_supplier_id and s.discontinued_at is null
      and not exists (select 1 from _rows r where r.code = s.code);
    get diagnostics v_discontinued = row_count;
  end if;

  -- Linked price book costs follow.
  update public.price_book_items p set material_cost_cents = round(s.cost_cents * p.supplier_qty)
  from public.supplier_items s where p.supplier_item_id = s.id and s.id in (select id from _changed);
  get diagnostics v_n = row_count; v_pb := v_pb + v_n;
  update public.price_book_item_materials m set unit_cost_cents = round(s.cost_cents * m.supplier_qty)
  from public.supplier_items s where m.supplier_item_id = s.id and s.id in (select id from _changed);
  get diagnostics v_n = row_count; v_pb := v_pb + v_n;
  update public.price_book_item_variation_materials m set unit_cost_cents = round(s.cost_cents * m.supplier_qty)
  from public.supplier_items s where m.supplier_item_id = s.id and s.id in (select id from _changed);
  get diagnostics v_n = row_count; v_pb := v_pb + v_n;

  update public.supplier_price_lists
     set row_count = (select count(*) from _rows), new_count = v_new, changed_count = v_changed,
         unchanged_count = v_unchanged, discontinued_count = v_discontinued, price_book_updates = v_pb
   where id = v_list;
  update public.inventory_suppliers set price_list_updated_at = now() where id = p_supplier_id;

  return jsonb_build_object(
    'price_list_id', v_list, 'rows', (select count(*) from _rows), 'new', v_new, 'changed', v_changed,
    'unchanged', v_unchanged, 'discontinued', v_discontinued, 'price_book_updates', v_pb
  );
end;
$$;

revoke all on function public.supplier_price_list_apply(uuid, jsonb, boolean, text, text, date) from public, anon;
grant execute on function public.supplier_price_list_apply(uuid, jsonb, boolean, text, text, date) to authenticated;

-- Linking (or re-linking) a price book item or material line sets its cost
-- from the supplier item straight away.
create or replace function public.supplier_link_cost()
returns trigger
language plpgsql
as $$
declare
  v_cost bigint;
begin
  if new.supplier_item_id is not null
     and (tg_op = 'INSERT' or new.supplier_item_id is distinct from old.supplier_item_id or new.supplier_qty is distinct from old.supplier_qty) then
    select cost_cents into v_cost from public.supplier_items where id = new.supplier_item_id;
    if v_cost is not null then
      if tg_table_name = 'price_book_items' then
        new.material_cost_cents := round(v_cost * new.supplier_qty);
      else
        new.unit_cost_cents := round(v_cost * new.supplier_qty);
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger price_book_items_supplier_link before insert or update of supplier_item_id, supplier_qty on public.price_book_items
  for each row execute function public.supplier_link_cost();
create trigger price_book_item_materials_supplier_link before insert or update of supplier_item_id, supplier_qty on public.price_book_item_materials
  for each row execute function public.supplier_link_cost();
create trigger price_book_item_variation_materials_supplier_link before insert or update of supplier_item_id, supplier_qty on public.price_book_item_variation_materials
  for each row execute function public.supplier_link_cost();

-- ---------------------------------------------------------------------------
-- 4. Bills
-- ---------------------------------------------------------------------------
create table public.supplier_bills (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  supplier_id      uuid references public.inventory_suppliers (id) on delete set null,
  supplier_name    text,                 -- as printed on the bill
  bill_number      text,
  bill_date        date,
  due_date         date,
  reference        text,                 -- order number / job reference on the bill
  subtotal_cents   bigint not null default 0,   -- ex GST
  gst_cents        bigint not null default 0,
  total_cents      bigint not null default 0,
  -- reading: Claude is reading the file; needs_review: check it;
  -- approved: checked, counts towards job costs and can go to Xero
  status           text not null default 'needs_review' check (status in ('reading', 'needs_review', 'approved')),
  source           text not null default 'upload' check (source in ('upload', 'phone', 'email', 'manual')),
  job_card_id      uuid references public.job_cards (id) on delete set null,  -- the job for new lines
  notes            text,
  storage_path     text,                 -- job-files: <tenant>/bill-<id>/<file>
  file_name        text,
  mime_type        text,
  from_email       text,                 -- emailed bills
  read_error       text,
  concerns         text[] not null default '{}',
  created_by       uuid references public.profiles (id) on delete set null,
  approved_by      uuid references public.profiles (id) on delete set null,
  approved_at      timestamptz,
  xero_bill_id     text,
  xero_status      text,                 -- DRAFT, SUBMITTED, AUTHORISED, PAID, VOIDED, DELETED
  xero_pushed_at   timestamptz,
  xero_error       text,
  xero_attachment_error text,
  paid_at          timestamptz,          -- from Xero
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index supplier_bills_tenant_created_idx on public.supplier_bills (tenant_id, created_at desc);
create index supplier_bills_supplier_number_idx on public.supplier_bills (supplier_id, lower(bill_number));
create index supplier_bills_xero_open_idx on public.supplier_bills (tenant_id) where xero_bill_id is not null and paid_at is null;

create trigger set_supplier_bills_updated_at
  before update on public.supplier_bills
  for each row execute function public.set_updated_at();

create table public.supplier_bill_lines (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  bill_id           uuid not null references public.supplier_bills (id) on delete cascade,
  sort_order        integer not null default 0,
  code              text,
  description       text not null default '',
  quantity          numeric(12, 3) not null default 1,
  unit_cost_cents   bigint not null default 0,    -- ex GST
  line_total_cents  bigint not null default 0,    -- ex GST
  gst_applicable    boolean not null default true,
  job_card_id       uuid references public.job_cards (id) on delete set null,
  supplier_item_id  uuid references public.supplier_items (id) on delete set null,
  xero_account_code text
);

create index supplier_bill_lines_bill_idx on public.supplier_bill_lines (bill_id, sort_order);
create index supplier_bill_lines_job_idx on public.supplier_bill_lines (job_card_id) where job_card_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Xero settings for bills
-- ---------------------------------------------------------------------------
alter table public.tenants
  -- where bill lines go, unless the supplier has its own (Xero's default
  -- "Purchases" account is 300)
  add column xero_purchases_account_code text not null default '300',
  -- how a bill arrives in Xero: DRAFT, SUBMITTED (awaiting approval) or
  -- AUTHORISED (awaiting payment)
  add column xero_bill_status text not null default 'DRAFT' check (xero_bill_status in ('DRAFT', 'SUBMITTED', 'AUTHORISED'));

-- ---------------------------------------------------------------------------
-- 6. RLS - admins of the company
-- ---------------------------------------------------------------------------
alter table public.supplier_price_lists enable row level security;
alter table public.supplier_items       enable row level security;
alter table public.supplier_bills       enable row level security;
alter table public.supplier_bill_lines  enable row level security;

create policy "supplier_price_lists: admin" on public.supplier_price_lists
  for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.is_admin())
  with check (tenant_id = public.current_tenant_id() and public.is_admin());
create policy "supplier_items: admin" on public.supplier_items
  for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.is_admin())
  with check (tenant_id = public.current_tenant_id() and public.is_admin());
create policy "supplier_bills: admin" on public.supplier_bills
  for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.is_admin())
  with check (tenant_id = public.current_tenant_id() and public.is_admin());
create policy "supplier_bill_lines: admin" on public.supplier_bill_lines
  for all to authenticated
  using (tenant_id = public.current_tenant_id() and public.is_admin())
  with check (tenant_id = public.current_tenant_id() and public.is_admin());

-- Files: bills under <tenant>/bill-<id>/ and price lists under
-- <tenant>/pricelist-<supplier id>/ in job-files, admins only (the phone's
-- uploads go through supplier-bill-read with the service role). Deleting is
-- the existing "job-files: admin deletes" policy.
create policy "job-files: admin reads bills and price lists" on storage.objects
  for select using (
    bucket_id = 'job-files'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
    and ((storage.foldername(name))[2] like 'bill-%' or (storage.foldername(name))[2] like 'pricelist-%')
    and public.is_admin()
  );
create policy "job-files: admin uploads bills and price lists" on storage.objects
  for insert with check (
    bucket_id = 'job-files'
    and (storage.foldername(name))[1] = public.current_tenant_id()::text
    and ((storage.foldername(name))[2] like 'bill-%' or (storage.foldername(name))[2] like 'pricelist-%')
    and public.is_admin()
  );

-- Products per supplier, for the Suppliers list (runs as the caller, so RLS
-- limits it to admins of the company).
create or replace function public.supplier_item_counts()
returns table (supplier_id uuid, items bigint)
language sql
stable
as $$
  select supplier_id, count(*) from public.supplier_items where discontinued_at is null group by supplier_id;
$$;
