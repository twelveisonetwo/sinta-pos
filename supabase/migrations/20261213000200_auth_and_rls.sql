-- =====================================================================
-- Authentication helpers, profile bootstrap and Row Level Security
-- =====================================================================

-- Role helpers. SECURITY DEFINER so they can read profiles without
-- recursing through profiles' own RLS policies.
create or replace function public.current_role_key()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select r.key
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = auth.uid() and p.is_active
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_role_key() is not null, false)
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_role_key() = 'admin', false)
$$;

revoke all on function public.current_role_key() from public;
revoke all on function public.is_active_user() from public;
revoke all on function public.is_admin() from public;
grant execute on function public.current_role_key() to authenticated, service_role;
grant execute on function public.is_active_user() to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;

-- Create a profile whenever an auth user is created.
-- The very first user becomes the admin; everyone after is a cashier
-- unless an admin created them with app_metadata.role = 'admin'.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role_key text;
begin
  perform pg_advisory_xact_lock(hashtext('handle_new_user'));
  if not exists (select 1 from public.profiles) then
    v_role_key := 'admin';
  else
    v_role_key := case when coalesce(new.raw_app_meta_data ->> 'role', '') = 'admin' then 'admin' else 'cashier' end;
  end if;

  insert into public.profiles (id, email, full_name, role_id)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    (select id from public.roles where key = v_role_key)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Protect against an admin locking everyone out: at least one active admin must remain.
create or replace function public.ensure_an_admin_remains()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles p join public.roles r on r.id = p.role_id
    where r.key = 'admin' and p.is_active
  ) then
    raise exception 'At least one active administrator is required' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

create constraint trigger profiles_keep_admin
  after update or delete on public.profiles
  deferrable initially deferred
  for each row execute function public.ensure_an_admin_remains();

-- ---------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------
alter table public.roles enable row level security;
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.inventory_levels enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.receipt_counters enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.refund_items enable row level security;
alter table public.audit_logs enable row level security;
alter table public.application_settings enable row level security;
alter table public.spreadsheet_connections enable row level security;
alter table public.spreadsheet_sync_jobs enable row level security;
alter table public.spreadsheet_sync_logs enable row level security;

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;

-- roles
create policy roles_read on public.roles for select to authenticated using (public.is_active_user());

-- profiles: see yourself; admins see and manage everyone.
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_admin_update on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- categories & products: every active user reads, admins write.
create policy categories_read on public.categories for select to authenticated using (public.is_active_user());
create policy categories_admin_insert on public.categories for insert to authenticated with check (public.is_admin());
create policy categories_admin_update on public.categories for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy categories_admin_delete on public.categories for delete to authenticated using (public.is_admin());

create policy products_read on public.products for select to authenticated using (public.is_active_user());
create policy products_admin_insert on public.products for insert to authenticated with check (public.is_admin());
create policy products_admin_update on public.products for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy products_admin_delete on public.products for delete to authenticated using (public.is_admin());

-- inventory: levels readable by all active users (POS shows stock); movements admin only.
-- All writes go through SECURITY DEFINER functions.
create policy inventory_levels_read on public.inventory_levels for select to authenticated using (public.is_active_user());
create policy inventory_movements_admin_read on public.inventory_movements for select to authenticated using (public.is_admin());

-- sales: admins see everything; cashiers see their own sales. Inserts only via complete_sale().
create policy sales_read on public.sales for select to authenticated
  using (public.is_admin() or (public.is_active_user() and cashier_id = auth.uid()));
create policy sale_items_read on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id
    and (public.is_admin() or (public.is_active_user() and s.cashier_id = auth.uid()))));
create policy payments_read on public.payments for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id
    and (public.is_admin() or (public.is_active_user() and s.cashier_id = auth.uid()))));
create policy refunds_read on public.refunds for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id
    and (public.is_admin() or (public.is_active_user() and s.cashier_id = auth.uid()))));
create policy refund_items_read on public.refund_items for select to authenticated
  using (exists (select 1 from public.refunds rf join public.sales s on s.id = rf.sale_id where rf.id = refund_id
    and (public.is_admin() or (public.is_active_user() and s.cashier_id = auth.uid()))));

-- audit logs: admins read only. Nobody can update or delete.
create policy audit_logs_admin_read on public.audit_logs for select to authenticated using (public.is_admin());

-- settings: active users read (tax, receipt header); admins update.
create policy settings_read on public.application_settings for select to authenticated using (public.is_active_user());
create policy settings_admin_update on public.application_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Google Sheets tables: admins only.
create policy sheet_conn_admin_all on public.spreadsheet_connections for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy sheet_jobs_admin_read on public.spreadsheet_sync_jobs for select to authenticated using (public.is_admin());
create policy sheet_logs_admin_read on public.spreadsheet_sync_logs for select to authenticated using (public.is_admin());

-- Table privileges for the authenticated role (RLS still applies on top).
grant select on all tables in schema public to authenticated;
grant insert, update, delete on public.categories, public.products to authenticated;
grant update (full_name, role_id, is_active) on public.profiles to authenticated;
grant update (value, updated_by) on public.application_settings to authenticated;
grant insert, update, delete on public.spreadsheet_connections to authenticated;
revoke all on public.receipt_counters from authenticated;
