-- =====================================================================
-- Pictures from the PRICES list (shipped in public/products) and the
-- updated bracelet line-up: beaded / patterned 0.300, wax cord 0.400,
-- charms +0.100 each (an add-on item tapped once per charm).
-- Only fills a picture where none has been uploaded yet.
-- =====================================================================
update public.products p set image_path = v.path
from (values
  ('HAIR-01', '/products/hair-01.webp'), ('HAIR-02', '/products/hair-02.webp'),
  ('HAIR-03', '/products/hair-03.webp'), ('HAIR-04', '/products/hair-04.webp'),
  ('HAIR-05', '/products/hair-05.webp'), ('HAIR-06', '/products/hair-06.webp'),
  ('HAIR-07', '/products/hair-07.webp'), ('HAIR-08', '/products/hair-08.webp'),
  ('NAIL-01', '/products/nail-01.webp'), ('NAIL-02', '/products/nail-02.webp'),
  ('NAIL-04', '/products/nail-04.webp'), ('NAIL-05', '/products/nail-05.webp'),
  ('BRAC-01', '/products/brac-01.webp'), ('BRAC-02', '/products/brac-02.webp'),
  ('BRAC-03', '/products/brac-03.webp')
) as v(sku, path)
where p.sku = v.sku and p.image_path is null;

update public.products set name = 'Beaded bracelet', price_fils = 300,
  description = 'Seed-bead bracelet, price each'
where sku = 'BRAC-01';
update public.products set name = 'Wax cord bracelet (customizable)', price_fils = 400,
  description = 'Adjustable wax cord bracelet, no charms. Add charms separately (+0.100 each)'
where sku = 'BRAC-02';
update public.products set name = 'Patterned bracelet', price_fils = 300,
  description = 'Patterned beaded bracelet with gold accents'
where sku = 'BRAC-03';

insert into public.products (name, sku, description, category_id, price_fils, track_inventory, eligible_levels, image_path)
select 'Charm add-on', 'CHARM-01', 'Add a charm to a bracelet, +0.100 each. Tap once per charm.', c.id, 100, false,
       array['elementary','middle','high'], '/products/charm.webp'
from public.categories c
where c.name = 'Bracelets'
  and not exists (select 1 from public.products where lower(sku) = 'charm-01');
