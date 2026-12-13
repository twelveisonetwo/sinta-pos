-- =====================================================================
-- Reservations: book a service for a student at a time, with a hold
-- time limit. Unpaid bookings expire when the hold runs out. Paying goes
-- through the normal checkout (so the money is in Sales and the Sheet);
-- the sale is then linked to the reservation.
-- =====================================================================
alter table public.receipt_counters drop constraint if exists receipt_counters_scope_check;
alter table public.receipt_counters add constraint receipt_counters_scope_check check (scope in ('sale', 'refund', 'reservation'));

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  product_id uuid not null references public.products (id) on delete restrict,
  quantity integer not null default 1 check (quantity between 1 and 50),
  price_fils bigint not null check (price_fils >= 0),
  customer_name text not null check (length(trim(customer_name)) between 1 and 120),
  customer_grade text check (customer_grade is null or length(customer_grade) <= 40),
  customer_section text check (customer_section is null or length(customer_section) <= 40),
  customer_level text check (customer_level is null or customer_level in ('elementary', 'middle', 'high')),
  scheduled_at timestamptz,
  hold_until timestamptz not null,
  status text not null default 'reserved' check (status in ('reserved', 'paid', 'done', 'cancelled')),
  sale_id uuid references public.sales (id) on delete restrict,
  notes text check (notes is null or length(notes) <= 500),
  cancel_reason text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'paid' or sale_id is not null)
);
create index reservations_status_idx on public.reservations (status, hold_until);
create index reservations_scheduled_idx on public.reservations (scheduled_at);
create index reservations_product_idx on public.reservations (product_id);
create index reservations_sale_idx on public.reservations (sale_id);
create index reservations_created_by_idx on public.reservations (created_by);

create trigger reservations_updated_at before update on public.reservations
  for each row execute function public.set_updated_at();

alter table public.reservations enable row level security;
create policy reservations_read on public.reservations for select to authenticated
  using ((select public.is_active_user()));
revoke all on public.reservations from anon, authenticated;
grant select on public.reservations to authenticated;

-- "Expired" is derived, never stored: an unpaid booking whose hold has passed.
create or replace view public.reservations_view
with (security_invoker = true) as
select r.*,
       case when r.status = 'reserved' and r.hold_until < now() then 'expired' else r.status end as effective_status,
       p.name as product_name, p.image_path, s.receipt_number, pr.full_name as created_by_name
from public.reservations r
join public.products p on p.id = r.product_id
left join public.sales s on s.id = r.sale_id
left join public.profiles pr on pr.id = r.created_by;
grant select on public.reservations_view to authenticated;

create or replace function public.create_reservation(
  p_product_id uuid,
  p_customer_name text,
  p_customer_grade text,
  p_customer_section text,
  p_scheduled_at timestamptz,
  p_hold_minutes integer,
  p_quantity integer default 1,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product record;
  v_level text;
  v_id uuid;
  v_day date := (now() at time zone public.app_timezone())::date;
  v_n integer;
begin
  perform public.require_active_user();
  if p_hold_minutes is null or p_hold_minutes < 5 or p_hold_minutes > 60 * 24 * 14 then
    raise exception 'Choose a hold time between 5 minutes and 14 days' using errcode = '22023';
  end if;
  select id, name, price_fils, status, eligible_levels into v_product from public.products where id = p_product_id;
  if v_product.id is null or v_product.status <> 'active' then
    raise exception 'That item is not available' using errcode = 'P0002';
  end if;

  if nullif(trim(coalesce(p_customer_grade, '')), '') is not null then
    select g ->> 'level' into v_level
    from jsonb_array_elements(coalesce(public.get_setting('school') -> 'grades', '[]'::jsonb)) g
    where g ->> 'grade' = trim(p_customer_grade) limit 1;
    if v_level is null then
      raise exception 'Unknown grade "%"', p_customer_grade using errcode = '22023';
    end if;
    if not (v_level = any (v_product.eligible_levels)) then
      raise exception '% is not available for % students', v_product.name,
        case v_level when 'elementary' then 'elementary' when 'middle' then 'middle school' else 'high school' end
        using errcode = 'P0003';
    end if;
  end if;

  insert into public.receipt_counters (scope, day, last_value) values ('reservation', v_day, 1)
  on conflict (scope, day) do update set last_value = public.receipt_counters.last_value + 1
  returning last_value into v_n;

  insert into public.reservations (code, product_id, quantity, price_fils, customer_name, customer_grade,
    customer_section, customer_level, scheduled_at, hold_until, notes, created_by)
  values ('R' || to_char(v_day, 'YYMMDD') || '-' || lpad(v_n::text, 3, '0'), p_product_id,
    coalesce(p_quantity, 1), v_product.price_fils * coalesce(p_quantity, 1), trim(p_customer_name),
    nullif(trim(coalesce(p_customer_grade, '')), ''), nullif(trim(coalesce(p_customer_section, '')), ''),
    v_level, p_scheduled_at, now() + make_interval(mins => p_hold_minutes),
    nullif(trim(coalesce(p_notes, '')), ''), auth.uid())
  returning id into v_id;

  perform public.write_audit('reservation.create', 'reservation', v_id, jsonb_build_object('product', v_product.name));
  return v_id;
end;
$$;

-- Status changes: done (service given), cancelled (with reason), extend (more hold time).
create or replace function public.update_reservation(p_id uuid, p_action text, p_reason text default null, p_extra_minutes integer default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.reservations%rowtype;
begin
  perform public.require_active_user();
  select * into r from public.reservations where id = p_id for update;
  if r.id is null then raise exception 'Reservation not found' using errcode = 'P0002'; end if;

  if p_action = 'done' then
    if r.status not in ('reserved', 'paid') then raise exception 'This reservation is already closed' using errcode = '22023'; end if;
    if r.status = 'reserved' then raise exception 'Take payment first, then mark it done' using errcode = '22023'; end if;
    update public.reservations set status = 'done' where id = p_id;
  elsif p_action = 'cancel' then
    if r.status not in ('reserved', 'paid') then raise exception 'This reservation is already closed' using errcode = '22023'; end if;
    if r.status = 'paid' then raise exception 'It is paid: refund the sale in Sales first, then cancel' using errcode = '22023'; end if;
    update public.reservations set status = 'cancelled', cancel_reason = nullif(trim(coalesce(p_reason, '')), '') where id = p_id;
  elsif p_action = 'extend' then
    if r.status <> 'reserved' then raise exception 'Only unpaid reservations have a time limit' using errcode = '22023'; end if;
    if p_extra_minutes is null or p_extra_minutes < 5 or p_extra_minutes > 60 * 24 * 14 then
      raise exception 'Choose between 5 minutes and 14 days' using errcode = '22023';
    end if;
    update public.reservations set hold_until = greatest(hold_until, now()) + make_interval(mins => p_extra_minutes) where id = p_id;
  else
    raise exception 'Unknown action %', p_action using errcode = '22023';
  end if;
  perform public.write_audit('reservation.' || p_action, 'reservation', p_id, jsonb_build_object('reason', p_reason));
end;
$$;

-- Called right after checkout: links the sale and marks the reservation paid.
create or replace function public.mark_reservation_paid(p_id uuid, p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.reservations%rowtype;
begin
  perform public.require_active_user();
  select * into r from public.reservations where id = p_id for update;
  if r.id is null then raise exception 'Reservation not found' using errcode = 'P0002'; end if;
  if r.status = 'paid' and r.sale_id = p_sale_id then return; end if; -- idempotent
  if r.status <> 'reserved' then raise exception 'This reservation is not waiting for payment' using errcode = '22023'; end if;
  if not exists (select 1 from public.sale_items where sale_id = p_sale_id and product_id = r.product_id) then
    raise exception 'That sale does not include the reserved item' using errcode = '22023';
  end if;
  update public.reservations set status = 'paid', sale_id = p_sale_id where id = p_id;
  perform public.write_audit('reservation.paid', 'reservation', p_id, jsonb_build_object('sale_id', p_sale_id));
end;
$$;

revoke all on function public.create_reservation(uuid, text, text, text, timestamptz, integer, integer, text) from public, anon, authenticated;
revoke all on function public.update_reservation(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.mark_reservation_paid(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_reservation(uuid, text, text, text, timestamptz, integer, integer, text) to authenticated;
grant execute on function public.update_reservation(uuid, text, text, integer) to authenticated;
grant execute on function public.mark_reservation_paid(uuid, uuid) to authenticated;
