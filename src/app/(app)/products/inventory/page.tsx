import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/app/page-header";
import { PRODUCT_TABS } from "../tabs";
import { InventoryView, type StockRow, type MovementRow } from "./inventory-view";

export const metadata = { title: "Stock" };

export default async function InventoryPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: products }, { data: movements }, settings] = await Promise.all([
    supabase.from("products").select("id, name, sku, min_stock, status, track_inventory, inventory_levels(quantity, opening_stock, updated_at)")
      .eq("track_inventory", true).neq("status", "archived").order("name"),
    supabase.from("inventory_movements")
      .select("id, product_id, movement_type, quantity_change, quantity_before, quantity_after, reason, created_at, products(name), profiles(full_name)")
      .order("created_at", { ascending: false }).limit(200),
    getSettings(),
  ]);

  const rows: StockRow[] = (products ?? []).map((p) => {
    const inv = p.inventory_levels as unknown as { quantity: number; updated_at: string } | { quantity: number; updated_at: string }[] | null;
    const level = Array.isArray(inv) ? inv[0] : inv;
    return { id: p.id, name: p.name, sku: p.sku, min_stock: p.min_stock, status: p.status, quantity: level?.quantity ?? 0, updated_at: level?.updated_at ?? null };
  });
  const history: MovementRow[] = (movements ?? []).map((m) => ({
    id: m.id, movement_type: m.movement_type, quantity_change: m.quantity_change, quantity_after: m.quantity_after,
    reason: m.reason, created_at: m.created_at,
    product: (m.products as unknown as { name: string } | null)?.name ?? "—",
    by: (m.profiles as unknown as { full_name: string } | null)?.full_name ?? "System",
  }));

  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader title="Products" description="Stock levels, deliveries, corrections and full history." tabs={PRODUCT_TABS} activeTab="/products/inventory" />
      <InventoryView rows={rows} history={history} allowNegative={settings.inventory.allow_negative_stock} />
    </main>
  );
}
