-- =====================================================================
-- Performance: evaluate auth helpers once per query (not per row) in
-- RLS policies, and index foreign keys flagged by the Supabase advisor.
-- =====================================================================

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists sales_read on public.sales;
create policy sales_read on public.sales for select to authenticated
  using ((select public.is_admin()) or ((select public.is_active_user()) and cashier_id = (select auth.uid())));

drop policy if exists sale_items_read on public.sale_items;
create policy sale_items_read on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id
    and ((select public.is_admin()) or ((select public.is_active_user()) and s.cashier_id = (select auth.uid())))));

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id
    and ((select public.is_admin()) or ((select public.is_active_user()) and s.cashier_id = (select auth.uid())))));

drop policy if exists refunds_read on public.refunds;
create policy refunds_read on public.refunds for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id
    and ((select public.is_admin()) or ((select public.is_active_user()) and s.cashier_id = (select auth.uid())))));

drop policy if exists refund_items_read on public.refund_items;
create policy refund_items_read on public.refund_items for select to authenticated
  using (exists (select 1 from public.refunds rf join public.sales s on s.id = rf.sale_id where rf.id = refund_id
    and ((select public.is_admin()) or ((select public.is_active_user()) and s.cashier_id = (select auth.uid())))));

create index if not exists application_settings_updated_by_idx on public.application_settings (updated_by);
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_id);
create index if not exists inventory_movements_created_by_idx on public.inventory_movements (created_by);
create index if not exists products_created_by_idx on public.products (created_by);
create index if not exists products_updated_by_idx on public.products (updated_by);
create index if not exists refund_items_product_idx on public.refund_items (product_id);
create index if not exists refund_items_sale_item_idx on public.refund_items (sale_item_id);
create index if not exists refunds_created_by_idx on public.refunds (created_by);
create index if not exists sales_voided_by_idx on public.sales (voided_by);
create index if not exists spreadsheet_connections_created_by_idx on public.spreadsheet_connections (created_by);
create index if not exists spreadsheet_sync_jobs_connection_idx on public.spreadsheet_sync_jobs (connection_id);
create index if not exists spreadsheet_sync_logs_job_idx on public.spreadsheet_sync_logs (job_id);
