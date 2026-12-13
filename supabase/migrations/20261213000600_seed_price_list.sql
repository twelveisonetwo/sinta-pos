-- =====================================================================
-- Starting catalogue from the PRICES price list (editable in the app).
-- Services (hair, nails, pre-order pins) do not track stock.
-- Bracelets track stock and start at 0: enter your counts in Products > Stock.
-- =====================================================================
insert into public.categories (name, color, sort_order) values
  ('Hairstyles', '#db2777', 1),
  ('Nails', '#7c3aed', 2),
  ('Bracelets', '#0d9488', 3),
  ('Pins (pre-order)', '#ea580c', 4)
on conflict do nothing;

with c as (select id, name from public.categories)
insert into public.products (name, sku, description, category_id, price_fils, track_inventory, eligible_levels)
select v.name, v.sku, v.description, c.id, v.price_fils, v.track, v.levels
from (values
  ('Pigtail braids with bows', 'HAIR-01', 'Two braided pigtails finished with ribbons', 'Hairstyles', 1000, false, array['elementary','middle','high']),
  ('Sleek braided ponytail', 'HAIR-02', 'High ponytail with braided sides', 'Hairstyles', 1500, false, array['elementary','middle','high']),
  ('Multi-braid ponytail', 'HAIR-03', 'Low ponytail with several braids', 'Hairstyles', 1000, false, array['elementary','middle','high']),
  ('Half-up French braid', 'HAIR-04', 'French braid tied half-up', 'Hairstyles', 800, false, array['elementary','middle','high']),
  ('Dutch braids', 'HAIR-05', 'Two Dutch braids', 'Hairstyles', 1500, false, array['elementary','middle','high']),
  ('Messy fishtail braid', 'HAIR-06', 'Loose textured fishtail braid', 'Hairstyles', 1000, false, array['elementary','middle','high']),
  ('Braided low bun', 'HAIR-07', 'Side braids into a low bun', 'Hairstyles', 2000, false, array['elementary','middle','high']),
  ('Braided half-up waves', 'HAIR-08', 'Side braid half-up with waves', 'Hairstyles', 600, false, array['elementary','middle','high']),
  ('Simple nails', 'NAIL-01', 'No glue, flat colour / simple design, glitter and stickers, flat press-ons with stickers', 'Nails', 600, false, array['elementary']),
  ('Simple patterns', 'NAIL-02', 'Simple painted patterns', 'Nails', 700, false, array['elementary']),
  ('Customized nail art', 'NAIL-03', 'Customized nail art', 'Nails', 1000, false, array['elementary']),
  ('Long press-ons', 'NAIL-04', 'Long press-ons with glue, polish + sticker/glitter', 'Nails', 1000, false, array['elementary','middle','high']),
  ('Designer press-on set', 'NAIL-05', 'Hand-painted designer press-on set', 'Nails', 1200, false, array['elementary','middle','high']),
  ('Beaded bracelet', 'BRAC-01', 'Seed-bead bracelet, price each', 'Bracelets', 300, true, array['elementary','middle','high']),
  ('Customizable charm bracelet', 'BRAC-02', 'Cord bracelet with chosen charms', 'Bracelets', 400, true, array['elementary','middle','high']),
  ('Gold-accent beaded bracelet', 'BRAC-03', 'Beaded bracelet with gold accents', 'Bracelets', 300, true, array['elementary','middle','high']),
  ('Club pin (pre-order)', 'PIN-01', 'Club pin, pre-ordered through the marketing team', 'Pins (pre-order)', 300, false, array['elementary','middle','high']),
  ('Customized pin (pre-order)', 'PIN-02', 'Personal customized pin, pre-order', 'Pins (pre-order)', 400, false, array['elementary','middle','high'])
) as v(name, sku, description, category, price_fils, track, levels)
join c on c.name = v.category
where not exists (select 1 from public.products p where lower(p.sku) = lower(v.sku));
