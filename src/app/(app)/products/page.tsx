import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { productImageUrl } from "@/lib/images";
import { PageHeader } from "@/components/app/page-header";
import { PRODUCT_TABS } from "./tabs";
import { ProductsTable, type ProductRow } from "./products-table";

export const metadata = { title: "Products" };

export default async function ProductsPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data, error }, { data: categories }] = await Promise.all([
    supabase
      .from("products")
      .select("id, name, sku, description, category_id, price_fils, image_path, status, min_stock, track_inventory, eligible_levels, updated_at, inventory_levels(quantity)")
      .order("name"),
    supabase.from("categories").select("id, name, color").order("sort_order").order("name"),
  ]);
  if (error) throw new Error(error.message);

  const rows: ProductRow[] = (data ?? []).map((p) => {
    const inv = p.inventory_levels as unknown as { quantity: number } | { quantity: number }[] | null;
    return {
      ...p,
      price_fils: Number(p.price_fils),
      stock: Array.isArray(inv) ? (inv[0]?.quantity ?? 0) : (inv?.quantity ?? 0),
      image_url: productImageUrl(p.image_path),
    } as ProductRow;
  });

  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Products"
        description="Manage what you sell, prices, pictures and who can buy each item."
        tabs={PRODUCT_TABS}
        activeTab="/products"
      />
      <ProductsTable products={rows} categories={categories ?? []} />
    </main>
  );
}
