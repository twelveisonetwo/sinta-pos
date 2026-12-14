-- Hair clips: ribbon and flower 0.050, star 0.100. No stock count until one is set.
insert into public.categories (name, color, sort_order)
select 'Hair clips', '#9e5a4a', 5
where not exists (select 1 from public.categories where lower(name) = 'hair clips');

insert into public.products (name, sku, description, category_id, price_fils, track_inventory, eligible_levels)
select v.name, v.sku, v.description, c.id, v.price, false, array['elementary','middle','high']
from (values
  ('Ribbon clip', 'CLIP-01', 'Ribbon hair clip, 0.050 each.', 50),
  ('Flower clip', 'CLIP-02', 'Flower hair clip, 0.050 each.', 50),
  ('Star clip',   'CLIP-03', 'Star hair clip, 0.100 each.', 100)
) as v(name, sku, description, price)
cross join public.categories c
where lower(c.name) = 'hair clips'
  and not exists (select 1 from public.products p where lower(p.sku) = lower(v.sku));
