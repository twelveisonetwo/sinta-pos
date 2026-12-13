-- =====================================================================
-- Least-privilege grants. Supabase grants every new table and function to
-- anon and authenticated by default; tighten that explicitly so that
-- RLS + SECURITY DEFINER functions are the only way in.
-- =====================================================================

-- Tables: anon gets nothing; authenticated gets only what the app needs (RLS still applies).
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.receipt_counters from authenticated;
grant insert, update, delete on public.categories, public.products to authenticated;
grant update (full_name, role_id, is_active) on public.profiles to authenticated;
grant update (value, updated_by) on public.application_settings to authenticated;
grant insert, update on public.spreadsheet_connections to authenticated;

-- Functions: nobody but the owner / service_role, then re-grant the app-facing ones.
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.current_role_key(),
  public.is_active_user(),
  public.is_admin(),
  public.get_setting(text),
  public.app_timezone(),
  public.create_product(text, bigint, text, text, uuid, text, text, integer, boolean, integer, text[]),
  public.adjust_inventory(uuid, text, integer, text),
  public.complete_sale(uuid, jsonb, bigint, bigint, bigint, text, text, text, text),
  public.record_refund(uuid, jsonb, text, boolean),
  public.void_sale(uuid, text),
  public.request_full_sheet_sync(),
  public.retry_sheet_jobs(uuid),
  public.dashboard_summary(),
  public.sales_report(date, date)
to authenticated;

-- Future objects created in public should not be exposed automatically.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon;

-- Pin search_path on the remaining helper functions.
alter function public.set_updated_at() set search_path = '';
alter function public.products_track_archive() set search_path = '';
alter function public.prevent_delete() set search_path = '';
alter function public.div_round(bigint, bigint) set search_path = '';
