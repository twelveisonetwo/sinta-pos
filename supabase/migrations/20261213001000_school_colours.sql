-- School colours for the starting categories (maroon / rose / gold / bronze).
update public.categories set color = v.color
from (values ('Hairstyles', '#7a1f2b'), ('Nails', '#a8465c'), ('Bracelets', '#b8892e'), ('Pins (pre-order)', '#6b4a2b')) as v(name, color)
where categories.name = v.name;
