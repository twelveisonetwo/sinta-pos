-- =====================================================================
-- Reporting: dashboard, sales reports and Google Sheets data feeds.
-- All figures come from the actual sales / refunds / movements tables.
-- =====================================================================

-- Net units sold per sale line (sold minus refunded).
create or replace view public.sale_lines_net
with (security_invoker = true) as
select si.*, (si.quantity - si.refunded_quantity) as net_quantity, s.created_at as sold_at, s.status as sale_status
from public.sale_items si
join public.sales s on s.id = si.sale_id;

create or replace function public.period_summary(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select * from public.sales
    where created_at >= p_from and created_at < p_to and status <> 'voided'
  ),
  r as (
    select coalesce(sum(amount_fils), 0) as refunds
    from public.refunds where kind = 'refund' and created_at >= p_from and created_at < p_to
  ),
  items as (
    select coalesce(sum(si.quantity - si.refunded_quantity), 0) as n
    from public.sale_items si join s on s.id = si.sale_id
  )
  select jsonb_build_object(
    'gross_fils', coalesce((select sum(total_fils) from s), 0),
    'refunds_fils', (select refunds from r),
    'net_fils', coalesce((select sum(total_fils) from s), 0) - (select refunds from r),
    'discount_fils', coalesce((select sum(discount_fils) from s), 0),
    'tax_fils', coalesce((select sum(tax_fils) from s), 0),
    'transactions', (select count(*) from s),
    'items_sold', (select n from items),
    'average_fils', case when (select count(*) from s) = 0 then 0
                    else public.div_round((select sum(total_fils) from s)::bigint, (select count(*) from s)::bigint) end
  )
$$;
revoke all on function public.period_summary(timestamptz, timestamptz) from public;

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

-- Sales report for a date range (inclusive, local dates).
create or replace function public.sales_report(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz text := public.app_timezone();
  v_start timestamptz := p_from::timestamp at time zone v_tz;
  v_end timestamptz := (p_to + 1)::timestamp at time zone v_tz;
begin
  perform public.require_admin();
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a range of at most one year' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'summary', public.period_summary(v_start, v_end),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', d::date, 'total_fils', coalesce(t.total, 0), 'transactions', coalesce(t.n, 0)) order by d)
      from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
      left join (
        select date_trunc('day', created_at at time zone v_tz) as b, sum(total_fils - refunded_fils) as total, count(*) as n
        from public.sales where status <> 'voided' and created_at >= v_start and created_at < v_end group by 1
      ) t on t.b = d), '[]'::jsonb),
    'by_product', coalesce((
      select jsonb_agg(x order by x.revenue desc) from (
        select si.product_id, max(si.product_name) as name, max(c.name) as category,
               sum(si.quantity - si.refunded_quantity)::integer as qty,
               sum(si.unit_price_fils * (si.quantity - si.refunded_quantity))::bigint as revenue
        from public.sale_items si join public.sales s on s.id = si.sale_id
        left join public.products p on p.id = si.product_id
        left join public.categories c on c.id = p.category_id
        where s.status <> 'voided' and s.created_at >= v_start and s.created_at < v_end
        group by si.product_id) x where x.qty > 0), '[]'::jsonb),
    'by_category', coalesce((
      select jsonb_agg(x order by x.revenue desc) from (
        select coalesce(c.name, 'Uncategorised') as name,
               sum(si.quantity - si.refunded_quantity)::integer as qty,
               sum(si.unit_price_fils * (si.quantity - si.refunded_quantity))::bigint as revenue
        from public.sale_items si join public.sales s on s.id = si.sale_id
        left join public.products p on p.id = si.product_id
        left join public.categories c on c.id = p.category_id
        where s.status <> 'voided' and s.created_at >= v_start and s.created_at < v_end
        group by 1) x where x.qty > 0), '[]'::jsonb),
    'by_cashier', coalesce((
      select jsonb_agg(x order by x.total desc) from (
        select coalesce(pr.full_name, 'Unknown') as name, count(*) as transactions, sum(s.total_fils - s.refunded_fils)::bigint as total
        from public.sales s left join public.profiles pr on pr.id = s.cashier_id
        where s.status <> 'voided' and s.created_at >= v_start and s.created_at < v_end
        group by 1) x), '[]'::jsonb),
    'by_level', coalesce((
      select jsonb_agg(x order by x.total desc) from (
        select coalesce(s.customer_level, 'unspecified') as name, count(*) as transactions, sum(s.total_fils - s.refunded_fils)::bigint as total
        from public.sales s
        where s.status <> 'voided' and s.created_at >= v_start and s.created_at < v_end
        group by 1) x), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.sales_report(date, date) from public;
grant execute on function public.sales_report(date, date) to authenticated;

-- ---------------------------------------------------------------------
-- Google Sheets feeds (service role only)
-- ---------------------------------------------------------------------
create or replace function public.sheet_product_rows()
returns table (
  product_id uuid, name text, sku text, category text, price_fils bigint, current_stock integer,
  min_stock integer, status text, eligible_levels text[], track_inventory boolean, updated_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.name, p.sku, c.name, p.price_fils, coalesce(il.quantity, 0), p.min_stock, p.status,
         p.eligible_levels, p.track_inventory, greatest(p.updated_at, coalesce(il.updated_at, p.updated_at))
  from public.products p
  left join public.categories c on c.id = p.category_id
  left join public.inventory_levels il on il.product_id = p.id
  order by c.sort_order nulls last, c.name nulls last, p.name
$$;

create or replace function public.sheet_inventory_rows()
returns table (
  product_id uuid, name text, opening_stock integer, stock_added integer, stock_sold integer,
  stock_adjustments integer, current_stock integer, min_stock integer, track_inventory boolean,
  status text, updated_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.name,
         coalesce(sum(m.quantity_change) filter (where m.movement_type = 'opening'), 0)::integer,
         coalesce(sum(m.quantity_change) filter (where m.movement_type = 'restock'), 0)::integer,
         (-coalesce(sum(m.quantity_change) filter (where m.movement_type in ('sale', 'refund', 'void')), 0))::integer,
         coalesce(sum(m.quantity_change) filter (where m.movement_type in ('adjustment', 'correction')), 0)::integer,
         coalesce(il.quantity, 0), p.min_stock, p.track_inventory, p.status,
         greatest(coalesce(il.updated_at, p.updated_at), p.updated_at)
  from public.products p
  left join public.inventory_levels il on il.product_id = p.id
  left join public.inventory_movements m on m.product_id = p.id
  group by p.id, p.name, il.quantity, p.min_stock, p.track_inventory, p.status, il.updated_at, p.updated_at
  order by p.name
$$;

-- One row per sale line, plus one row per refunded line (negative amounts).
-- line_key is stable and unique, used to de-duplicate rows in the sheet.
create or replace function public.sheet_sale_lines(p_sale_ids uuid[] default null, p_refund_ids uuid[] default null)
returns table (
  line_key text, record_type text, receipt_number text, transaction_id uuid, created_at timestamptz,
  cashier text, customer_name text, customer_grade text, customer_section text, customer_level text,
  product_name text, sku text, quantity integer, unit_price_fils bigint, line_total_fils bigint,
  subtotal_fils bigint, discount_fils bigint, tax_fils bigint, total_fils bigint,
  amount_received_fils bigint, change_fils bigint, payment_method text, status text)
language sql
stable
security definer
set search_path = public
as $$
  select * from (
    select 'sale:' || si.id, 'Sale', s.receipt_number, s.id, s.created_at,
           coalesce(pr.full_name, ''), s.customer_name, s.customer_grade, s.customer_section, s.customer_level,
           si.product_name, si.sku, si.quantity, si.unit_price_fils, si.line_total_fils,
           s.subtotal_fils, s.discount_fils, s.tax_fils, s.total_fils, s.amount_received_fils, s.change_fils,
           s.payment_method, 'Paid'
    from public.sale_items si
    join public.sales s on s.id = si.sale_id
    left join public.profiles pr on pr.id = s.cashier_id
    where (p_sale_ids is null and p_refund_ids is null) or s.id = any (coalesce(p_sale_ids, '{}'))
    union all
    select 'refund:' || ri.id, case rf.kind when 'void' then 'Cancelled' else 'Refund' end,
           rf.refund_number, s.id, rf.created_at,
           coalesce(pr.full_name, ''), s.customer_name, s.customer_grade, s.customer_section, s.customer_level,
           si.product_name, si.sku, -ri.quantity, si.unit_price_fils, -ri.amount_fils,
           0::bigint, 0::bigint, 0::bigint, -rf.amount_fils, 0::bigint, rf.amount_fils,
           'cash', case rf.kind when 'void' then 'Voided' else 'Refunded' end
    from public.refund_items ri
    join public.refunds rf on rf.id = ri.refund_id
    join public.sale_items si on si.id = ri.sale_item_id
    join public.sales s on s.id = rf.sale_id
    left join public.profiles pr on pr.id = rf.created_by
    where (p_sale_ids is null and p_refund_ids is null) or rf.id = any (coalesce(p_refund_ids, '{}'))
  ) x
  order by 5, 3, 1
$$;

create or replace function public.sheet_daily_rows()
returns table (
  day date, transactions bigint, items_sold bigint, gross_fils bigint, discount_fils bigint,
  tax_fils bigint, refunds_fils bigint, net_fils bigint)
language sql
stable
security definer
set search_path = public
as $$
  with tz as (select public.app_timezone() as z),
  s as (
    select (s.created_at at time zone (select z from tz))::date as day, count(*) as n,
           sum(s.subtotal_fils) as gross, sum(s.discount_fils) as disc, sum(s.tax_fils) as tax, sum(s.total_fils) as total
    from public.sales s where s.status <> 'voided' group by 1),
  i as (
    select (s.created_at at time zone (select z from tz))::date as day, sum(si.quantity - si.refunded_quantity) as items
    from public.sale_items si join public.sales s on s.id = si.sale_id where s.status <> 'voided' group by 1),
  r as (
    select (created_at at time zone (select z from tz))::date as day, sum(amount_fils) as refunds
    from public.refunds where kind = 'refund' group by 1),
  days as (select day from s union select day from r)
  select d.day, coalesce(s.n, 0), coalesce(i.items, 0)::bigint, coalesce(s.gross, 0)::bigint, coalesce(s.disc, 0)::bigint,
         coalesce(s.tax, 0)::bigint, coalesce(r.refunds, 0)::bigint,
         (coalesce(s.total, 0) - coalesce(r.refunds, 0))::bigint
  from days d left join s using (day) left join i using (day) left join r using (day)
  order by d.day desc
$$;

create or replace function public.sheet_monthly_rows()
returns table (
  month text, revenue_fils bigint, transactions bigint, items_sold bigint, best_sellers text, inventory_summary text)
language sql
stable
security definer
set search_path = public
as $$
  with tz as (select public.app_timezone() as z),
  s as (
    select to_char(s.created_at at time zone (select z from tz), 'YYYY-MM') as m, count(*) as n, sum(s.total_fils) as total
    from public.sales s where s.status <> 'voided' group by 1),
  r as (
    select to_char(created_at at time zone (select z from tz), 'YYYY-MM') as m, sum(amount_fils) as refunds
    from public.refunds where kind = 'refund' group by 1),
  pi as (
    select to_char(s.created_at at time zone (select z from tz), 'YYYY-MM') as m, si.product_name,
           sum(si.quantity - si.refunded_quantity) as q
    from public.sale_items si join public.sales s on s.id = si.sale_id
    where s.status <> 'voided' group by 1, 2),
  best as (
    select m, string_agg(product_name || ' (' || q || ')', ', ' order by q desc) filter (where rn <= 3) as names,
           sum(q) as items
    from (select pi.*, row_number() over (partition by m order by q desc, product_name) rn from pi) x
    group by m),
  mv as (
    select to_char(created_at at time zone (select z from tz), 'YYYY-MM') as m,
           coalesce(sum(quantity_change) filter (where movement_type in ('opening', 'restock')), 0) as added,
           -coalesce(sum(quantity_change) filter (where movement_type in ('sale', 'refund', 'void')), 0) as sold,
           coalesce(sum(quantity_change) filter (where movement_type in ('adjustment', 'correction')), 0) as adj
    from public.inventory_movements group by 1),
  months as (select m from s union select m from r union select m from mv)
  select mo.m, (coalesce(s.total, 0) - coalesce(r.refunds, 0))::bigint, coalesce(s.n, 0), coalesce(best.items, 0)::bigint,
         coalesce(best.names, ''),
         'Added ' || coalesce(mv.added, 0) || ', sold ' || coalesce(mv.sold, 0) || ', adjusted ' || coalesce(mv.adj, 0)
  from months mo left join s using (m) left join r using (m) left join best using (m) left join mv using (m)
  order by mo.m desc
$$;

revoke all on function public.sheet_product_rows() from public;
revoke all on function public.sheet_inventory_rows() from public;
revoke all on function public.sheet_sale_lines(uuid[], uuid[]) from public;
revoke all on function public.sheet_daily_rows() from public;
revoke all on function public.sheet_monthly_rows() from public;
grant execute on function public.sheet_product_rows() to service_role;
grant execute on function public.sheet_inventory_rows() to service_role;
grant execute on function public.sheet_sale_lines(uuid[], uuid[]) to service_role;
grant execute on function public.sheet_daily_rows() to service_role;
grant execute on function public.sheet_monthly_rows() to service_role;
