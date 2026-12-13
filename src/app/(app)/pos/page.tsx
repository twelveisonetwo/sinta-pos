import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings";
import { productImageUrl } from "@/lib/images";
import { PosScreen, type PosProduct, type PosReservation } from "./pos-screen";

export const metadata = { title: "Cashier" };

export default async function PosPage({ searchParams }: { searchParams: Promise<{ reservation?: string }> }) {
  const user = await requireUser();
  const { reservation: reservationId } = await searchParams;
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

  let reservation: PosReservation | null = null;
  if (reservationId && /^[0-9a-f-]{36}$/i.test(reservationId)) {
    const { data: r } = await supabase
      .from("reservations")
      .select("id, code, product_id, quantity, customer_name, customer_grade, customer_section, status")
      .eq("id", reservationId)
      .maybeSingle();
    if (r && r.status === "reserved") {
      reservation = {
        id: r.id, code: r.code, productId: r.product_id, quantity: r.quantity,
        name: r.customer_name, grade: r.customer_grade ?? "", section: r.customer_section ?? "",
      };
    }
  }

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
      userId={user.id}
      reservation={reservation}
    />
  );
}
