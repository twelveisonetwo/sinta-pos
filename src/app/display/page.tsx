import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { createClient } from "@/lib/supabase/server";
import { productImageUrl } from "@/lib/images";
import { CustomerDisplay, type MenuProduct } from "./customer-display";

export const metadata = { title: "Customer screen" };

export default async function DisplayPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [settings, { data: products }, { data: categories }] = await Promise.all([
    getSettings(),
    supabase
      .from("products")
      .select("id, name, price_fils, image_path, category_id, track_inventory, inventory_levels(quantity)")
      .eq("status", "active")
      .order("name"),
    supabase.from("categories").select("id, name, color").eq("is_active", true).order("sort_order").order("name"),
  ]);

  const allowNegative = settings.inventory.allow_negative_stock;
  const menu: MenuProduct[] = (products ?? []).map((p) => {
    const inv = p.inventory_levels as unknown as { quantity: number } | { quantity: number }[] | null;
    const qty = Array.isArray(inv) ? (inv[0]?.quantity ?? 0) : (inv?.quantity ?? 0);
    return {
      id: p.id,
      name: p.name,
      price_fils: Number(p.price_fils),
      image_url: productImageUrl(p.image_path),
      category_id: p.category_id,
      soldOut: p.track_inventory && !allowNegative && qty <= 0,
    };
  });

  return <CustomerDisplay userId={user.id} businessName={settings.business.name} products={menu} categories={categories ?? []} />;
}
