import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/app/page-header";
import { PRODUCT_TABS } from "../tabs";
import { CategoriesManager } from "./categories-manager";

export const metadata = { title: "Categories" };

export default async function CategoriesPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: categories }, { data: products }] = await Promise.all([
    supabase.from("categories").select("id, name, description, color, sort_order, is_active").order("sort_order").order("name"),
    supabase.from("products").select("category_id").neq("status", "archived"),
  ]);
  const counts: Record<string, number> = {};
  for (const p of products ?? []) if (p.category_id) counts[p.category_id] = (counts[p.category_id] ?? 0) + 1;
  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader title="Products" description="Group products into categories for the cashier screen." tabs={PRODUCT_TABS} activeTab="/products/categories" />
      <CategoriesManager categories={categories ?? []} counts={counts} />
    </main>
  );
}
