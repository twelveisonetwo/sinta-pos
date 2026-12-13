import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toCsv } from "@/lib/csv";
import { filsToDecimalString } from "@/lib/money";
import { localDateString } from "@/lib/format";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select("id, name, sku, description, price_fils, status, min_stock, track_inventory, eligible_levels, updated_at, categories(name), inventory_levels(quantity)")
    .order("name");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const csv = toCsv(
    ["id", "name", "sku", "category", "price", "description", "current_stock", "min_stock", "status", "track_inventory", "levels", "updated_at"],
    (data ?? []).map((p) => {
      const inv = p.inventory_levels as unknown as { quantity: number } | { quantity: number }[] | null;
      const qty = Array.isArray(inv) ? inv[0]?.quantity : inv?.quantity;
      return [p.id, p.name, p.sku, (p.categories as unknown as { name: string } | null)?.name ?? "", filsToDecimalString(Number(p.price_fils)),
        p.description, qty ?? 0, p.min_stock, p.status, p.track_inventory ? "yes" : "no",
        (p.eligible_levels as string[]).length === 3 ? "all" : (p.eligible_levels as string[]).join(","), p.updated_at];
    }),
  );
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="products-${localDateString()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
