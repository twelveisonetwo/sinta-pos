-- =====================================================================
-- POS core schema
-- Money is stored as BIGINT fils (1 BHD = 1000 fils). Never floats.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Roles and profiles
-- ---------------------------------------------------------------------
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key in ('admin', 'cashier')),
  name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.roles (key, name, description) values
  ('admin', 'Administrator', 'Full access: products, inventory, users, reports, integrations and settings.'),
  ('cashier', 'Cashier', 'Cashier screen, completing sales and viewing their own transactions.');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text not null default '',
  role_id uuid not null references public.roles (id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_role_id_idx on public.profiles (role_id);

-- ---------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  description text,
  color text not null default '#0f766e' check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index categories_name_unique on public.categories (lower(name));

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  sku text check (sku is null or length(trim(sku)) between 1 and 64),
  description text,
  category_id uuid references public.categories (id) on delete set null,
  price_fils bigint not null check (price_fils >= 0 and price_fils <= 100000000),
  image_path text,
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  min_stock integer not null default 0 check (min_stock >= 0),
  track_inventory boolean not null default true,
  -- School levels allowed to buy this item. Elementary-only items = '{elementary}'.
  eligible_levels text[] not null default array['elementary', 'middle', 'high']
    check (cardinality(eligible_levels) > 0 and eligible_levels <@ array['elementary', 'middle', 'high']),
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index products_sku_unique on public.products (lower(sku)) where sku is not null;
create index products_category_idx on public.products (category_id);
create index products_status_idx on public.products (status);
create index products_name_idx on public.products (lower(name));

-- ---------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------
create table public.inventory_levels (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null unique references public.products (id) on delete cascade,
  quantity integer not null default 0,
  opening_stock integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete restrict,
  movement_type text not null check (movement_type in
    ('opening', 'restock', 'sale', 'adjustment', 'correction', 'refund', 'void')),
  quantity_change integer not null,
  quantity_before integer not null,
  quantity_after integer not null,
  reason text,
  reference_type text check (reference_type in ('sale', 'refund', 'manual')),
  reference_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (quantity_after = quantity_before + quantity_change)
);
create index inventory_movements_product_idx on public.inventory_movements (product_id, created_at desc);
create index inventory_movements_created_idx on public.inventory_movements (created_at desc);
create index inventory_movements_reference_idx on public.inventory_movements (reference_type, reference_id);

-- ---------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------
create table public.receipt_counters (
  scope text not null check (scope in ('sale', 'refund')),
  day date not null,
  last_value integer not null default 0,
  primary key (scope, day)
);

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  idempotency_key uuid not null unique,
  cashier_id uuid not null references public.profiles (id) on delete restrict,
  status text not null default 'completed'
    check (status in ('completed', 'partially_refunded', 'refunded', 'voided')),
  item_count integer not null check (item_count > 0),
  subtotal_fils bigint not null check (subtotal_fils >= 0),
  discount_fils bigint not null default 0 check (discount_fils >= 0),
  tax_fils bigint not null default 0 check (tax_fils >= 0),
  tax_rate_bp integer not null default 0 check (tax_rate_bp between 0 and 10000),
  tax_inclusive boolean not null default false,
  total_fils bigint not null check (total_fils >= 0),
  amount_received_fils bigint not null check (amount_received_fils >= 0),
  change_fils bigint not null check (change_fils >= 0),
  refunded_fils bigint not null default 0 check (refunded_fils >= 0),
  payment_method text not null default 'cash' check (payment_method in ('cash')),
  customer_name text check (customer_name is null or length(trim(customer_name)) between 1 and 120),
  customer_grade text check (customer_grade is null or length(customer_grade) <= 40),
  customer_section text check (customer_section is null or length(customer_section) <= 40),
  customer_level text check (customer_level is null or customer_level in ('elementary', 'middle', 'high')),
  notes text,
  voided_at timestamptz,
  voided_by uuid references public.profiles (id) on delete set null,
  void_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_fils <= subtotal_fils),
  check (amount_received_fils >= total_fils),
  check (change_fils = amount_received_fils - total_fils),
  check (refunded_fils <= total_fils)
);
create index sales_created_idx on public.sales (created_at desc);
create index sales_cashier_idx on public.sales (cashier_id, created_at desc);
create index sales_status_idx on public.sales (status);
create index sales_customer_name_idx on public.sales (lower(customer_name));

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete restrict,
  product_id uuid not null references public.products (id) on delete restrict,
  product_name text not null,
  sku text,
  unit_price_fils bigint not null check (unit_price_fils >= 0),
  quantity integer not null check (quantity > 0),
  line_total_fils bigint not null check (line_total_fils >= 0),
  refunded_quantity integer not null default 0,
  created_at timestamptz not null default now(),
  check (line_total_fils = unit_price_fils * quantity),
  check (refunded_quantity between 0 and quantity)
);
create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_product_idx on public.sale_items (product_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete restrict,
  method text not null default 'cash' check (method in ('cash')),
  amount_due_fils bigint not null check (amount_due_fils >= 0),
  amount_received_fils bigint not null check (amount_received_fils >= 0),
  change_fils bigint not null check (change_fils >= 0),
  created_at timestamptz not null default now()
);
create index payments_sale_idx on public.payments (sale_id);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  refund_number text not null unique,
  sale_id uuid not null references public.sales (id) on delete restrict,
  kind text not null default 'refund' check (kind in ('refund', 'void')),
  reason text not null check (length(trim(reason)) between 3 and 500),
  amount_fils bigint not null check (amount_fils >= 0),
  restocked boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index refunds_sale_idx on public.refunds (sale_id);
create index refunds_created_idx on public.refunds (created_at desc);

create table public.refund_items (
  id uuid primary key default gen_random_uuid(),
  refund_id uuid not null references public.refunds (id) on delete restrict,
  sale_item_id uuid not null references public.sale_items (id) on delete restrict,
  product_id uuid not null references public.products (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  amount_fils bigint not null check (amount_fils >= 0),
  created_at timestamptz not null default now()
);
create index refund_items_refund_idx on public.refund_items (refund_id);

-- ---------------------------------------------------------------------
-- Audit, settings
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

create table public.application_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.application_settings (key, value) values
  ('business', jsonb_build_object(
      'name', 'Glam Glow Go',
      'address', '',
      'phone', '',
      'vat_number', '',
      'receipt_footer', 'Thank you for your purchase!')),
  ('tax', jsonb_build_object('enabled', false, 'rate_bp', 1000, 'inclusive', true, 'label', 'VAT')),
  ('inventory', jsonb_build_object('allow_negative_stock', false)),
  ('pos', jsonb_build_object(
      'quick_cash_fils', jsonb_build_array(500, 1000, 5000, 10000, 20000),
      'allow_cashier_discount', true,
      'timezone', 'Asia/Bahrain')),
  ('school', jsonb_build_object(
      'require_student_info', true,
      'grades', jsonb_build_array(
        jsonb_build_object('grade', 'Grade 1', 'level', 'elementary'),
        jsonb_build_object('grade', 'Grade 2', 'level', 'elementary'),
        jsonb_build_object('grade', 'Grade 3', 'level', 'elementary'),
        jsonb_build_object('grade', 'Grade 4', 'level', 'elementary'),
        jsonb_build_object('grade', 'Grade 5', 'level', 'elementary'),
        jsonb_build_object('grade', 'Grade 6', 'level', 'elementary'),
        jsonb_build_object('grade', 'Grade 7', 'level', 'middle'),
        jsonb_build_object('grade', 'Grade 8', 'level', 'middle'),
        jsonb_build_object('grade', 'Grade 9', 'level', 'middle'),
        jsonb_build_object('grade', 'Grade 10', 'level', 'high'),
        jsonb_build_object('grade', 'Grade 11', 'level', 'high'),
        jsonb_build_object('grade', 'Grade 12', 'level', 'high'),
        jsonb_build_object('grade', 'Staff / Teacher', 'level', 'high'))));

-- ---------------------------------------------------------------------
-- Google Sheets synchronization (outbox pattern)
-- ---------------------------------------------------------------------
create table public.spreadsheet_connections (
  id uuid primary key default gen_random_uuid(),
  spreadsheet_id text not null check (spreadsheet_id ~ '^[A-Za-z0-9_-]{20,}$'),
  is_active boolean not null default true,
  status text not null default 'pending' check (status in ('pending', 'connected', 'error', 'disconnected')),
  service_account_email text,
  last_checked_at timestamptz,
  last_successful_sync_at timestamptz,
  last_full_sync_at timestamptz,
  last_error text,
  sync_lock_until timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- only one active connection at a time
create unique index spreadsheet_connections_one_active on public.spreadsheet_connections ((true)) where is_active;

create table public.spreadsheet_sync_jobs (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid references public.spreadsheet_connections (id) on delete cascade,
  idempotency_key text not null unique,
  event_type text not null check (event_type in (
    'product_created', 'product_updated', 'product_archived',
    'sale_completed', 'inventory_changed', 'refund_recorded', 'full_sync')),
  entity_type text,
  entity_id uuid,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'processing', 'succeeded', 'failed', 'dead')),
  attempts integer not null default 0,
  max_attempts integer not null default 8,
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index spreadsheet_sync_jobs_ready_idx on public.spreadsheet_sync_jobs (status, next_attempt_at);
create index spreadsheet_sync_jobs_created_idx on public.spreadsheet_sync_jobs (created_at desc);

create table public.spreadsheet_sync_logs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.spreadsheet_sync_jobs (id) on delete set null,
  level text not null check (level in ('info', 'warn', 'error')),
  message text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index spreadsheet_sync_logs_created_idx on public.spreadsheet_sync_logs (created_at desc);

-- ---------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['roles', 'profiles', 'categories', 'products', 'inventory_levels',
    'sales', 'application_settings', 'spreadsheet_connections', 'spreadsheet_sync_jobs']
  loop
    execute format('create trigger set_updated_at before update on public.%I
      for each row execute function public.set_updated_at()', t);
  end loop;
end;
$$;
