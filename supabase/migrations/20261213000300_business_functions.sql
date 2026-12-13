-- =====================================================================
-- Business logic: checkout, inventory, refunds, voids, audit, sync queue
-- All money in BIGINT fils. All writes to sales/inventory go through
-- these functions so every change is atomic and audited.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Utilities
-- ---------------------------------------------------------------------
create or replace function public.get_setting(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select value from public.application_settings where key = p_key
$$;
revoke all on function public.get_setting(text) from public;
grant execute on function public.get_setting(text) to authenticated, service_role;

create or replace function public.app_timezone()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.get_setting('pos') ->> 'timezone', 'Asia/Bahrain')
$$;
revoke all on function public.app_timezone() from public;
grant execute on function public.app_timezone() to authenticated, service_role;

-- Integer division rounded half-up (for non-negative numerator, positive denominator).
create or replace function public.div_round(p_num bigint, p_den bigint)
returns bigint
language sql
immutable
as $$
  select (2 * p_num + p_den) / (2 * p_den)
$$;

create or replace function public.next_document_number(p_scope text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date := (now() at time zone public.app_timezone())::date;
  v_n integer;
begin
  insert into public.receipt_counters (scope, day, last_value)
  values (p_scope, v_day, 1)
  on conflict (scope, day) do update set last_value = public.receipt_counters.last_value + 1
  returning last_value into v_n;

  return (case p_scope when 'sale' then 'S' else 'RF' end)
    || to_char(v_day, 'YYMMDD') || '-' || lpad(v_n::text, 4, '0');
end;
$$;
revoke all on function public.next_document_number(text) from public;

create or replace function public.write_audit(p_action text, p_entity_type text, p_entity_id uuid, p_details jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb))
$$;
revoke all on function public.write_audit(text, text, uuid, jsonb) from public;

create or replace function public.require_active_user()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_active_user() then
    raise exception 'Not signed in or account disabled' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
end;
$$;

-- Internal: apply a stock change and record the movement. Caller must hold the row lock.
create or replace function public.apply_stock_change(
  p_product_id uuid,
  p_change integer,
  p_type text,
  p_reason text,
  p_reference_type text,
  p_reference_id uuid,
  p_allow_negative boolean
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before integer;
  v_after integer;
begin
  select quantity into v_before from public.inventory_levels where product_id = p_product_id for update;
  if not found then
    insert into public.inventory_levels (product_id, quantity) values (p_product_id, 0);
    v_before := 0;
  end if;

  v_after := v_before + p_change;
  if v_after < 0 and not p_allow_negative then
    raise exception 'Not enough stock (have %, need %)', v_before, -p_change using errcode = 'P0002';
  end if;

  update public.inventory_levels
     set quantity = v_after,
         opening_stock = case when p_type = 'opening' then v_after else opening_stock end
   where product_id = p_product_id;

  insert into public.inventory_movements
    (product_id, movement_type, quantity_change, quantity_before, quantity_after, reason, reference_type, reference_id, created_by)
  values
    (p_product_id, p_type, p_change, v_before, v_after, p_reason, p_reference_type, p_reference_id, auth.uid());

  return v_after;
end;
$$;
revoke all on function public.apply_stock_change(uuid, integer, text, text, text, uuid, boolean) from public;

create or replace function public.negative_stock_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((public.get_setting('inventory') ->> 'allow_negative_stock')::boolean, false)
$$;

-- Every product gets an inventory row.
create or replace function public.create_inventory_level()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.inventory_levels (product_id, quantity) values (new.id, 0)
  on conflict (product_id) do nothing;
  return new;
end;
$$;
create trigger products_create_inventory_level
  after insert on public.products
  for each row execute function public.create_inventory_level();

-- Keep archived_at in step with status.
create or replace function public.products_track_archive()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'archived' and (tg_op = 'INSERT' or old.status is distinct from 'archived') then
    new.archived_at := now();
  elsif new.status <> 'archived' then
    new.archived_at := null;
  end if;
  if auth.uid() is not null then
    new.updated_by := auth.uid();
    if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, auth.uid()); end if;
  end if;
  return new;
end;
$$;
create trigger products_track_archive
  before insert or update on public.products
  for each row execute function public.products_track_archive();

-- ---------------------------------------------------------------------
-- Product creation with opening stock (atomic)
-- ---------------------------------------------------------------------
create or replace function public.create_product(
  p_name text,
  p_price_fils bigint,
  p_sku text default null,
  p_description text default null,
  p_category_id uuid default null,
  p_image_path text default null,
  p_status text default 'active',
  p_min_stock integer default 0,
  p_track_inventory boolean default true,
  p_opening_stock integer default 0,
  p_eligible_levels text[] default array['elementary', 'middle', 'high']
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  perform public.require_admin();
  if p_opening_stock < 0 then
    raise exception 'Opening stock cannot be negative' using errcode = '22023';
  end if;

  insert into public.products
    (name, sku, description, category_id, price_fils, image_path, status, min_stock, track_inventory, eligible_levels)
  values
    (trim(p_name), nullif(trim(coalesce(p_sku, '')), ''), nullif(trim(coalesce(p_description, '')), ''),
     p_category_id, p_price_fils, p_image_path, coalesce(p_status, 'active'), coalesce(p_min_stock, 0),
     coalesce(p_track_inventory, true), coalesce(p_eligible_levels, array['elementary', 'middle', 'high']))
  returning id into v_id;

  if coalesce(p_opening_stock, 0) > 0 then
    perform public.apply_stock_change(v_id, p_opening_stock, 'opening', 'Opening stock', 'manual', null, false);
  end if;

  return v_id;
end;
$$;
revoke all on function public.create_product(text, bigint, text, text, uuid, text, text, integer, boolean, integer, text[]) from public;
grant execute on function public.create_product(text, bigint, text, text, uuid, text, text, integer, boolean, integer, text[]) to authenticated;

-- ---------------------------------------------------------------------
-- Inventory adjustments (admin)
--   restock     : p_quantity > 0 added
--   adjustment  : p_quantity is a signed change (damage, loss, found)
--   correction  : p_quantity is the new counted quantity
-- ---------------------------------------------------------------------
create or replace function public.adjust_inventory(
  p_product_id uuid,
  p_type text,
  p_quantity integer,
  p_reason text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current integer;
  v_change integer;
  v_after integer;
begin
  perform public.require_admin();
  if p_type not in ('restock', 'adjustment', 'correction') then
    raise exception 'Unknown adjustment type %', p_type using errcode = '22023';
  end if;
  if p_reason is null or length(trim(p_reason)) < 2 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'Product not found' using errcode = 'P0002';
  end if;

  select quantity into v_current from public.inventory_levels where product_id = p_product_id for update;
  v_current := coalesce(v_current, 0);

  if p_type = 'restock' then
    if p_quantity <= 0 then raise exception 'Restock quantity must be positive' using errcode = '22023'; end if;
    v_change := p_quantity;
  elsif p_type = 'adjustment' then
    if p_quantity = 0 then raise exception 'Adjustment cannot be zero' using errcode = '22023'; end if;
    v_change := p_quantity;
  else
    if p_quantity < 0 and not public.negative_stock_allowed() then
      raise exception 'Counted quantity cannot be negative' using errcode = '22023';
    end if;
    v_change := p_quantity - v_current;
    if v_change = 0 then return v_current; end if;
  end if;

  v_after := public.apply_stock_change(p_product_id, v_change, p_type, trim(p_reason), 'manual', null,
                                       public.negative_stock_allowed());
  perform public.write_audit('inventory.' || p_type, 'product', p_product_id,
    jsonb_build_object('change', v_change, 'quantity_after', v_after, 'reason', p_reason));
  return v_after;
end;
$$;
revoke all on function public.adjust_inventory(uuid, text, integer, text) from public;
grant execute on function public.adjust_inventory(uuid, text, integer, text) to authenticated;

-- ---------------------------------------------------------------------
-- Checkout
-- p_items: [{"product_id": "...", "quantity": 2}, ...]
-- Prices are read from the database, never trusted from the client.
-- ---------------------------------------------------------------------
create or replace function public.complete_sale(
  p_idempotency_key uuid,
  p_items jsonb,
  p_amount_received_fils bigint,
  p_discount_fils bigint default 0,
  p_expected_total_fils bigint default null,
  p_customer_name text default null,
  p_customer_grade text default null,
  p_customer_section text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.sales;
  v_sale_id uuid := gen_random_uuid();
  v_receipt text;
  v_tax jsonb := coalesce(public.get_setting('tax'), '{}'::jsonb);
  v_pos jsonb := coalesce(public.get_setting('pos'), '{}'::jsonb);
  v_school jsonb := coalesce(public.get_setting('school'), '{}'::jsonb);
  v_tax_enabled boolean := coalesce((v_tax ->> 'enabled')::boolean, false);
  v_tax_rate integer := case when coalesce((v_tax ->> 'enabled')::boolean, false)
                          then coalesce((v_tax ->> 'rate_bp')::integer, 0) else 0 end;
  v_tax_inclusive boolean := coalesce((v_tax ->> 'inclusive')::boolean, true);
  v_allow_negative boolean := public.negative_stock_allowed();
  v_level text;
  v_grade text := nullif(trim(coalesce(p_customer_grade, '')), '');
  v_name text := nullif(trim(coalesce(p_customer_name, '')), '');
  v_section text := nullif(trim(coalesce(p_customer_section, '')), '');
  v_subtotal bigint := 0;
  v_discount bigint := coalesce(p_discount_fils, 0);
  v_taxable bigint;
  v_tax_fils bigint := 0;
  v_total bigint;
  v_item_count integer := 0;
  r record;
begin
  perform public.require_active_user();

  if p_idempotency_key is null then
    raise exception 'Missing idempotency key' using errcode = '22023';
  end if;

  -- Serialize concurrent submissions with the same key, then short-circuit duplicates.
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  select * into v_existing from public.sales where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'sale_id', v_existing.id, 'receipt_number', v_existing.receipt_number,
      'total_fils', v_existing.total_fils, 'change_fils', v_existing.change_fils,
      'duplicate', true);
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'The cart is empty' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'Too many lines in one sale' using errcode = '22023';
  end if;
  if p_amount_received_fils is null or p_amount_received_fils < 0 then
    raise exception 'Invalid amount received' using errcode = '22023';
  end if;
  if v_discount < 0 then
    raise exception 'Discount cannot be negative' using errcode = '22023';
  end if;
  if v_discount > 0 and not public.is_admin()
     and not coalesce((v_pos ->> 'allow_cashier_discount')::boolean, true) then
    raise exception 'Cashiers are not allowed to give discounts' using errcode = '42501';
  end if;

  -- Student information and level eligibility.
  if v_grade is not null then
    select g ->> 'level' into v_level
    from jsonb_array_elements(coalesce(v_school -> 'grades', '[]'::jsonb)) g
    where g ->> 'grade' = v_grade
    limit 1;
    if v_level is null then
      raise exception 'Unknown grade "%"', v_grade using errcode = '22023';
    end if;
  end if;
  if coalesce((v_school ->> 'require_student_info')::boolean, false)
     and (v_name is null or v_grade is null or v_section is null) then
    raise exception 'Student name, grade and section are required' using errcode = '22023';
  end if;

  -- Normalise lines (merge duplicates), validate quantities.
  create temporary table if not exists _cart (product_id uuid primary key, quantity integer not null) on commit drop;
  truncate _cart;
  begin
    insert into _cart (product_id, quantity)
    select (e ->> 'product_id')::uuid, sum((e ->> 'quantity')::integer)
    from jsonb_array_elements(p_items) e
    group by (e ->> 'product_id')::uuid;
  exception when others then
    raise exception 'Invalid cart contents' using errcode = '22023';
  end;
  if exists (select 1 from _cart where product_id is null or quantity is null or quantity < 1 or quantity > 10000) then
    raise exception 'Each quantity must be between 1 and 10000' using errcode = '22023';
  end if;

  -- Lock products' stock rows in a stable order to avoid deadlocks.
  perform 1 from public.inventory_levels il
  where il.product_id in (select product_id from _cart)
  order by il.product_id
  for update;

  for r in
    select c.product_id, c.quantity, p.name, p.sku, p.price_fils, p.status, p.track_inventory,
           p.eligible_levels, coalesce(il.quantity, 0) as on_hand
    from _cart c
    left join public.products p on p.id = c.product_id
    left join public.inventory_levels il on il.product_id = c.product_id
    order by c.product_id
  loop
    if r.name is null then
      raise exception 'A product in the cart no longer exists' using errcode = 'P0002';
    end if;
    if r.status <> 'active' then
      raise exception '"%" is not available for sale', r.name using errcode = 'P0001';
    end if;
    if v_level is not null and not (v_level = any (r.eligible_levels)) then
      raise exception '"%" is not available for % students', r.name,
        case v_level when 'elementary' then 'elementary' when 'middle' then 'middle school' else 'high school' end
        using errcode = 'P0003';
    end if;
    if r.track_inventory and not v_allow_negative and r.on_hand < r.quantity then
      raise exception 'Not enough stock for "%" (have %, need %)', r.name, r.on_hand, r.quantity using errcode = 'P0002';
    end if;
    v_subtotal := v_subtotal + r.price_fils * r.quantity;
    v_item_count := v_item_count + r.quantity;
  end loop;

  if v_discount > v_subtotal then
    raise exception 'Discount cannot be more than the subtotal' using errcode = '22023';
  end if;

  v_taxable := v_subtotal - v_discount;
  if v_tax_rate > 0 then
    if v_tax_inclusive then
      v_tax_fils := public.div_round(v_taxable * v_tax_rate, 10000 + v_tax_rate);
      v_total := v_taxable;
    else
      v_tax_fils := public.div_round(v_taxable * v_tax_rate, 10000);
      v_total := v_taxable + v_tax_fils;
    end if;
  else
    v_total := v_taxable;
  end if;

  if p_expected_total_fils is not null and p_expected_total_fils <> v_total then
    raise exception 'Prices changed since the cart was loaded. Expected %, now %', p_expected_total_fils, v_total
      using errcode = 'P0004';
  end if;
  if p_amount_received_fils < v_total then
    raise exception 'Insufficient payment: % fils short', v_total - p_amount_received_fils using errcode = 'P0005';
  end if;

  v_receipt := public.next_document_number('sale');

  insert into public.sales (
    id, receipt_number, idempotency_key, cashier_id, status, item_count,
    subtotal_fils, discount_fils, tax_fils, tax_rate_bp, tax_inclusive, total_fils,
    amount_received_fils, change_fils, payment_method,
    customer_name, customer_grade, customer_section, customer_level, notes)
  values (
    v_sale_id, v_receipt, p_idempotency_key, auth.uid(), 'completed', v_item_count,
    v_subtotal, v_discount, v_tax_fils, v_tax_rate, v_tax_inclusive, v_total,
    p_amount_received_fils, p_amount_received_fils - v_total, 'cash',
    v_name, v_grade, v_section, v_level, nullif(trim(coalesce(p_notes, '')), ''));

  insert into public.sale_items (sale_id, product_id, product_name, sku, unit_price_fils, quantity, line_total_fils)
  select v_sale_id, c.product_id, p.name, p.sku, p.price_fils, c.quantity, p.price_fils * c.quantity
  from _cart c join public.products p on p.id = c.product_id
  order by p.name;

  insert into public.payments (sale_id, method, amount_due_fils, amount_received_fils, change_fils)
  values (v_sale_id, 'cash', v_total, p_amount_received_fils, p_amount_received_fils - v_total);

  for r in
    select c.product_id, c.quantity from _cart c
    join public.products p on p.id = c.product_id
    where p.track_inventory
    order by c.product_id
  loop
    perform public.apply_stock_change(r.product_id, -r.quantity, 'sale', 'Sale ' || v_receipt, 'sale', v_sale_id,
                                      v_allow_negative);
  end loop;

  return jsonb_build_object(
    'sale_id', v_sale_id, 'receipt_number', v_receipt,
    'total_fils', v_total, 'change_fils', p_amount_received_fils - v_total,
    'duplicate', false);
end;
$$;
revoke all on function public.complete_sale(uuid, jsonb, bigint, bigint, bigint, text, text, text, text) from public;
grant execute on function public.complete_sale(uuid, jsonb, bigint, bigint, bigint, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Refunds (admin). p_items: [{"sale_item_id": "...", "quantity": 1}]
-- ---------------------------------------------------------------------
create or replace function public.record_refund(
  p_sale_id uuid,
  p_items jsonb,
  p_reason text,
  p_restock boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales;
  v_refund_id uuid := gen_random_uuid();
  v_number text;
  v_gross bigint := 0;
  v_amount bigint;
  v_remaining_units integer;
  r record;
begin
  perform public.require_admin();
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'Please give a reason for the refund' using errcode = '22023';
  end if;

  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'Sale not found' using errcode = 'P0002'; end if;
  if v_sale.status in ('voided', 'refunded') then
    raise exception 'This sale is already %', v_sale.status using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Choose at least one item to refund' using errcode = '22023';
  end if;

  create temporary table if not exists _refund (sale_item_id uuid primary key, quantity integer not null) on commit drop;
  truncate _refund;
  begin
    insert into _refund
    select (e ->> 'sale_item_id')::uuid, sum((e ->> 'quantity')::integer)
    from jsonb_array_elements(p_items) e group by 1;
  exception when others then
    raise exception 'Invalid refund items' using errcode = '22023';
  end;

  if exists (select 1 from _refund rf
             where rf.sale_item_id is null
                or not exists (select 1 from public.sale_items si where si.id = rf.sale_item_id and si.sale_id = p_sale_id)) then
    raise exception 'Item does not belong to this sale' using errcode = '22023';
  end if;

  for r in
    select rf.sale_item_id, rf.quantity, si.product_id, si.unit_price_fils, si.quantity as sold, si.refunded_quantity
    from _refund rf join public.sale_items si on si.id = rf.sale_item_id and si.sale_id = p_sale_id
    order by si.id
    for update of si
  loop
    if r.quantity is null or r.quantity < 1 or r.quantity > r.sold - r.refunded_quantity then
      raise exception 'Cannot refund more than was sold' using errcode = '22023';
    end if;
    v_gross := v_gross + r.unit_price_fils * r.quantity;
  end loop;

  -- After this refund, how many units remain un-refunded?
  select sum(si.quantity - si.refunded_quantity - coalesce(rf.quantity, 0))::integer into v_remaining_units
  from public.sale_items si left join _refund rf on rf.sale_item_id = si.id
  where si.sale_id = p_sale_id;

  if v_remaining_units = 0 then
    v_amount := v_sale.total_fils - v_sale.refunded_fils;   -- final refund takes the exact remainder
  elsif v_sale.subtotal_fils = 0 then
    v_amount := 0;
  else
    -- Pro-rate discount and tax so a partial refund matches what was paid.
    v_amount := least(public.div_round(v_gross * v_sale.total_fils, v_sale.subtotal_fils),
                      v_sale.total_fils - v_sale.refunded_fils);
  end if;

  v_number := public.next_document_number('refund');
  insert into public.refunds (id, refund_number, sale_id, kind, reason, amount_fils, restocked, created_by)
  values (v_refund_id, v_number, p_sale_id, 'refund', trim(p_reason), v_amount, coalesce(p_restock, true), auth.uid());

  insert into public.refund_items (refund_id, sale_item_id, product_id, quantity, amount_fils)
  select v_refund_id, si.id, si.product_id, rf.quantity,
         case when v_gross = 0 then 0 else public.div_round(si.unit_price_fils * rf.quantity * v_amount, v_gross) end
  from _refund rf join public.sale_items si on si.id = rf.sale_item_id;

  update public.sale_items si set refunded_quantity = si.refunded_quantity + rf.quantity
  from _refund rf where rf.sale_item_id = si.id;

  update public.sales
     set refunded_fils = refunded_fils + v_amount,
         status = case when v_remaining_units = 0 then 'refunded' else 'partially_refunded' end
   where id = p_sale_id;

  if coalesce(p_restock, true) then
    for r in
      select si.product_id, sum(rf.quantity)::integer as qty
      from _refund rf join public.sale_items si on si.id = rf.sale_item_id
      join public.products p on p.id = si.product_id
      where p.track_inventory
      group by si.product_id order by si.product_id
    loop
      perform public.apply_stock_change(r.product_id, r.qty, 'refund', 'Refund ' || v_number, 'refund', v_refund_id, true);
    end loop;
  end if;

  perform public.write_audit('sale.refund', 'sale', p_sale_id,
    jsonb_build_object('refund_id', v_refund_id, 'refund_number', v_number, 'amount_fils', v_amount,
                       'reason', p_reason, 'restocked', coalesce(p_restock, true)));

  return jsonb_build_object('refund_id', v_refund_id, 'refund_number', v_number, 'amount_fils', v_amount);
end;
$$;
revoke all on function public.record_refund(uuid, jsonb, text, boolean) from public;
grant execute on function public.record_refund(uuid, jsonb, text, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Void / cancel a whole sale (admin). Records a 'void' refund and restocks everything.
-- ---------------------------------------------------------------------
create or replace function public.void_sale(p_sale_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales;
  v_refund_id uuid := gen_random_uuid();
  v_number text;
  r record;
begin
  perform public.require_admin();
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'Please give a reason for cancelling' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'Sale not found' using errcode = 'P0002'; end if;
  if v_sale.status <> 'completed' then
    raise exception 'Only a sale with no refunds can be cancelled (status is %)', v_sale.status using errcode = 'P0001';
  end if;

  v_number := public.next_document_number('refund');
  insert into public.refunds (id, refund_number, sale_id, kind, reason, amount_fils, restocked, created_by)
  values (v_refund_id, v_number, p_sale_id, 'void', trim(p_reason), v_sale.total_fils, true, auth.uid());

  insert into public.refund_items (refund_id, sale_item_id, product_id, quantity, amount_fils)
  select v_refund_id, si.id, si.product_id, si.quantity, si.line_total_fils
  from public.sale_items si where si.sale_id = p_sale_id;

  update public.sale_items set refunded_quantity = quantity where sale_id = p_sale_id;
  update public.sales
     set status = 'voided', refunded_fils = total_fils, voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
   where id = p_sale_id;

  for r in
    select si.product_id, sum(si.quantity)::integer as qty
    from public.sale_items si join public.products p on p.id = si.product_id
    where si.sale_id = p_sale_id and p.track_inventory
    group by si.product_id order by si.product_id
  loop
    perform public.apply_stock_change(r.product_id, r.qty, 'void', 'Cancelled ' || v_sale.receipt_number, 'refund', v_refund_id, true);
  end loop;

  perform public.write_audit('sale.void', 'sale', p_sale_id,
    jsonb_build_object('refund_id', v_refund_id, 'refund_number', v_number, 'reason', p_reason));
  return jsonb_build_object('refund_id', v_refund_id, 'refund_number', v_number, 'amount_fils', v_sale.total_fils);
end;
$$;
revoke all on function public.void_sale(uuid, text) from public;
grant execute on function public.void_sale(uuid, text) to authenticated;

-- Completed sales can never be deleted.
create or replace function public.prevent_delete()
returns trigger
language plpgsql
as $$
begin
  raise exception '% records cannot be deleted; use a refund or cancellation instead', tg_table_name using errcode = '42501';
end;
$$;
create trigger sales_no_delete before delete on public.sales for each row execute function public.prevent_delete();
create trigger sale_items_no_delete before delete on public.sale_items for each row execute function public.prevent_delete();
create trigger payments_no_delete before delete on public.payments for each row execute function public.prevent_delete();
create trigger refunds_no_delete before delete on public.refunds for each row execute function public.prevent_delete();
create trigger movements_no_delete before delete on public.inventory_movements for each row execute function public.prevent_delete();
create trigger audit_no_delete before delete on public.audit_logs for each row execute function public.prevent_delete();

-- ---------------------------------------------------------------------
-- Audit triggers for admin-managed tables
-- ---------------------------------------------------------------------
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_details jsonb;
begin
  if tg_op = 'DELETE' then
    v_id := old.id;
    v_details := jsonb_build_object('old', to_jsonb(old));
  elsif tg_op = 'INSERT' then
    v_id := new.id;
    v_details := jsonb_build_object('new', to_jsonb(new));
  else
    v_id := new.id;
    select jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value))
      into v_details
    from jsonb_each(to_jsonb(new)) n
    join jsonb_each(to_jsonb(old)) o on o.key = n.key
    where n.value is distinct from o.value
      and n.key not in ('updated_at', 'updated_by')
      and (tg_table_name <> 'spreadsheet_connections' or n.key not in
           ('sync_lock_until', 'last_successful_sync_at', 'last_full_sync_at', 'last_checked_at', 'last_error', 'status'));
    if v_details is null then return null; end if;
    v_details := jsonb_build_object('changes', v_details);
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), lower(tg_op), tg_table_name, v_id, v_details);
  return null;
end;
$$;

create trigger audit_products after insert or update or delete on public.products
  for each row execute function public.audit_row_change();
create trigger audit_categories after insert or update or delete on public.categories
  for each row execute function public.audit_row_change();
create trigger audit_profiles after update on public.profiles
  for each row execute function public.audit_row_change();
create trigger audit_settings after update on public.application_settings
  for each row execute function public.audit_row_change();
create trigger audit_sheet_connections after insert or update or delete on public.spreadsheet_connections
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------
-- Google Sheets outbox: jobs are inserted in the SAME transaction as the
-- business change, so a committed sale always has its sync job.
-- ---------------------------------------------------------------------
create or replace function public.enqueue_sheet_job(
  p_event_type text,
  p_entity_type text,
  p_entity_id uuid,
  p_idempotency_key text,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conn uuid;
begin
  select id into v_conn from public.spreadsheet_connections where is_active limit 1;
  if v_conn is null then
    return;  -- not connected: a full sync runs when the sheet is connected
  end if;
  insert into public.spreadsheet_sync_jobs (connection_id, idempotency_key, event_type, entity_type, entity_id, payload)
  values (v_conn, p_idempotency_key, p_event_type, p_entity_type, p_entity_id, coalesce(p_payload, '{}'::jsonb))
  on conflict (idempotency_key) do nothing;
end;
$$;
revoke all on function public.enqueue_sheet_job(text, text, uuid, text, jsonb) from public;
grant execute on function public.enqueue_sheet_job(text, text, uuid, text, jsonb) to service_role;

create or replace function public.sheet_job_from_product()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.enqueue_sheet_job('product_created', 'product', new.id, 'product_created:' || new.id);
  elsif new.status = 'archived' and old.status is distinct from 'archived' then
    perform public.enqueue_sheet_job('product_archived', 'product', new.id,
      'product_archived:' || new.id || ':' || extract(epoch from new.updated_at)::text);
  elsif (new.name, new.sku, new.price_fils, new.status, new.category_id, new.min_stock, new.eligible_levels)
        is distinct from (old.name, old.sku, old.price_fils, old.status, old.category_id, old.min_stock, old.eligible_levels) then
    perform public.enqueue_sheet_job('product_updated', 'product', new.id,
      'product_updated:' || new.id || ':' || extract(epoch from new.updated_at)::text);
  end if;
  return null;
end;
$$;
create trigger sheet_products after insert or update on public.products
  for each row execute function public.sheet_job_from_product();

create or replace function public.sheet_job_from_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Sale / refund / void movements are mirrored by their own sale or refund job.
  if new.movement_type in ('opening', 'restock', 'adjustment', 'correction') then
    perform public.enqueue_sheet_job('inventory_changed', 'inventory_movement', new.id, 'movement:' || new.id,
      jsonb_build_object('product_id', new.product_id, 'movement_type', new.movement_type));
  end if;
  return null;
end;
$$;
create trigger sheet_movements after insert on public.inventory_movements
  for each row execute function public.sheet_job_from_movement();

create or replace function public.sheet_job_from_sale()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.enqueue_sheet_job('sale_completed', 'sale', new.id, 'sale:' || new.id);
  return null;
end;
$$;
create trigger sheet_sales after insert on public.sales
  for each row execute function public.sheet_job_from_sale();

create or replace function public.sheet_job_from_refund()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.enqueue_sheet_job('refund_recorded', 'refund', new.id, 'refund:' || new.id);
  return null;
end;
$$;
create trigger sheet_refunds after insert on public.refunds
  for each row execute function public.sheet_job_from_refund();

-- Worker: claim a batch of due jobs (service role only).
create or replace function public.claim_sheet_jobs(p_limit integer default 25)
returns setof public.spreadsheet_sync_jobs
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.spreadsheet_sync_jobs j
     set status = 'processing', locked_at = now(), attempts = j.attempts + 1
   where j.id in (
     select id from public.spreadsheet_sync_jobs
      where (status in ('pending', 'failed') and next_attempt_at <= now())
         or (status = 'processing' and locked_at < now() - interval '5 minutes')
      order by created_at
      limit greatest(1, least(p_limit, 200))
      for update skip locked)
  returning j.*;
end;
$$;
revoke all on function public.claim_sheet_jobs(integer) from public;
grant execute on function public.claim_sheet_jobs(integer) to service_role;

-- Admin: request a full re-sync.
create or replace function public.request_full_sheet_sync()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_admin();
  perform public.enqueue_sheet_job('full_sync', null, null, 'full_sync:' || gen_random_uuid());
end;
$$;
revoke all on function public.request_full_sheet_sync() from public;
grant execute on function public.request_full_sheet_sync() to authenticated;

-- Admin: retry failed / dead jobs now.
create or replace function public.retry_sheet_jobs(p_job_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v_n integer;
begin
  perform public.require_admin();
  update public.spreadsheet_sync_jobs
     set status = 'pending', next_attempt_at = now(), attempts = 0, last_error = null, locked_at = null
   where status in ('failed', 'dead') and (p_job_id is null or id = p_job_id);
  get diagnostics v_n = row_count;
  perform public.write_audit('sheets.retry', 'spreadsheet_sync_job', p_job_id, jsonb_build_object('count', v_n));
  return v_n;
end;
$$;
revoke all on function public.retry_sheet_jobs(uuid) from public;
grant execute on function public.retry_sheet_jobs(uuid) to authenticated;

-- Worker lease so only one sync run writes to the spreadsheet at a time.
create or replace function public.acquire_sheet_sync_lock(p_seconds integer default 120)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid;
begin
  update public.spreadsheet_connections
     set sync_lock_until = now() + make_interval(secs => greatest(10, least(p_seconds, 600)))
   where is_active and (sync_lock_until is null or sync_lock_until < now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.release_sheet_sync_lock(p_connection_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.spreadsheet_connections set sync_lock_until = null where id = p_connection_id
$$;
revoke all on function public.acquire_sheet_sync_lock(integer) from public;
revoke all on function public.release_sheet_sync_lock(uuid) from public;
grant execute on function public.acquire_sheet_sync_lock(integer) to service_role;
grant execute on function public.release_sheet_sync_lock(uuid) to service_role;
