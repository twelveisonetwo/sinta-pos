-- Dashboard: running total of every sale since the stall opened.
create or replace function public.dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz text := public.app_timezone();
  v_now_local timestamp := now() at time zone v_tz;
  v_day_start timestamptz := date_trunc('day', v_now_local) at time zone v_tz;
  v_week_start timestamptz := date_trunc('week', v_now_local) at time zone v_tz;
  v_month_start timestamptz := date_trunc('month', v_now_local) at time zone v_tz;
  v_result jsonb;
begin
  perform public.require_admin();

  select jsonb_build_object(
    'timezone', v_tz,
    'today', public.period_summary(v_day_start, now() + interval '1 second'),
    'week', public.period_summary(v_week_start, now() + interval '1 second'),
    'month', public.period_summary(v_month_start, now() + interval '1 second'),
    'all_time', public.period_summary('2000-01-01'::timestamptz, now() + interval '1 second'),
    'best_sellers', coalesce((
      select jsonb_agg(x order by x.qty desc, x.revenue desc) from (
        select si.product_id, max(si.product_name) as name,
               sum(si.quantity - si.refunded_quantity)::integer as qty,
               sum(si.unit_price_fils * (si.quantity - si.refunded_quantity))::bigint as revenue
        from public.sale_items si join public.sales s on s.id = si.sale_id
        where s.status <> 'voided' and s.created_at >= v_month_start
        group by si.product_id
        having sum(si.quantity - si.refunded_quantity) > 0
        order by 3 desc, 4 desc limit 8) x), '[]'::jsonb),
    'low_stock', coalesce((
      select jsonb_agg(x order by x.quantity) from (
        select p.id, p.name, p.sku, il.quantity, p.min_stock
        from public.products p join public.inventory_levels il on il.product_id = p.id
        where p.track_inventory and p.status = 'active' and il.quantity <= p.min_stock
        order by il.quantity limit 20) x), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(x order by x.created_at desc) from (
        select s.id, s.receipt_number, s.created_at, s.total_fils, s.status, s.item_count,
               s.customer_name, s.customer_grade, s.customer_section, pr.full_name as cashier
        from public.sales s left join public.profiles pr on pr.id = s.cashier_id
        order by s.created_at desc limit 8) x), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', d::date, 'total_fils', coalesce(t.total, 0), 'transactions', coalesce(t.n, 0)) order by d)
      from generate_series(date_trunc('day', v_now_local) - interval '29 days', date_trunc('day', v_now_local), interval '1 day') d
      left join (
        select date_trunc('day', created_at at time zone v_tz) as b, sum(total_fils - refunded_fils) as total, count(*) as n
        from public.sales where status <> 'voided' and created_at >= v_day_start - interval '30 days'
        group by 1) t on t.b = d), '[]'::jsonb),
    'weekly', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', d::date, 'total_fils', coalesce(t.total, 0), 'transactions', coalesce(t.n, 0)) order by d)
      from generate_series(date_trunc('week', v_now_local) - interval '11 weeks', date_trunc('week', v_now_local), interval '1 week') d
      left join (
        select date_trunc('week', created_at at time zone v_tz) as b, sum(total_fils - refunded_fils) as total, count(*) as n
        from public.sales where status <> 'voided' and created_at >= v_week_start - interval '12 weeks'
        group by 1) t on t.b = d), '[]'::jsonb),
    'monthly', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', d::date, 'total_fils', coalesce(t.total, 0), 'transactions', coalesce(t.n, 0)) order by d)
      from generate_series(date_trunc('month', v_now_local) - interval '11 months', date_trunc('month', v_now_local), interval '1 month') d
      left join (
        select date_trunc('month', created_at at time zone v_tz) as b, sum(total_fils - refunded_fils) as total, count(*) as n
        from public.sales where status <> 'voided' and created_at >= v_month_start - interval '12 months'
        group by 1) t on t.b = d), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;
revoke all on function public.dashboard_summary() from public;
grant execute on function public.dashboard_summary() to authenticated;
