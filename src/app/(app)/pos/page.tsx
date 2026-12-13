import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings";
import { productImageUrl } from "@/lib/images";
import { PosScreen, type PosProduct } from "./pos-screen";

export const metadata = { title: "Cashier" };

export default async function PosPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data: products, error }, { data: categories }, settings] = await Promise.all([
    supabase
      .from("products")
      .select("id, name, sku, price_fils, image_path, category_id, track_inventory, min_stock, eligible_levels, inventory_levels(quantity)")
      .eq("status", "active")
      .order("name"),
    supabase.from("categories").select("id, name, color, sort_order").eq("is_active", true).order("sort_order").order("name"),
    getSettings(),
  ]);
  if (error) throw new Error(error.message);

  const list: PosProduct[] = (products ?? []).map((p) => {
    const inv = p.inventory_levels as unknown as { quantity: number } | { quantity: number }[] | null;
    const qty = Array.isArray(inv) ? (inv[0]?.quantity ?? 0) : (inv?.quantity ?? 0);
    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      price_fils: Number(p.price_fils),
      image_url: productImageUrl(p.image_path),
      category_id: p.category_id,
      track_inventory: p.track_inventory,
      eligible_levels: p.eligible_levels,
      stock: qty,
      min_stock: p.min_stock ?? 0,
    };
  });

  return (
    <PosScreen
      products={list}
      categories={categories ?? []}
      settings={settings}
      isAdmin={user.role === "admin"}
      cashierName={user.fullName}
    />
  );
}
