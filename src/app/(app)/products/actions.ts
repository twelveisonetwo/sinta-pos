"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/errors";
import { parseBHD } from "@/lib/money";
import { runSheetSyncSafely } from "@/lib/sheets/worker";

const LEVELS = ["elementary", "middle", "high"] as const;

const priceField = z
  .union([z.string(), z.number()])
  .transform((v, ctx) => {
    const fils = typeof v === "number" ? v : parseBHD(v);
    if (fils === null || !Number.isSafeInteger(fils) || fils < 0 || fils > 100_000_000) {
      ctx.addIssue({ code: "custom", message: "Enter a valid price in BD with up to 3 decimals (e.g. 1.500)" });
      return z.NEVER;
    }
    return fils;
  });

const productSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  sku: z.string().trim().max(64).optional().nullable().transform((v) => v || null),
  description: z.string().trim().max(1000).optional().nullable().transform((v) => v || null),
  category_id: z.string().uuid().optional().nullable().or(z.literal("")).transform((v) => v || null),
  price: priceField,
  image_path: z.string().max(300).optional().nullable().transform((v) => v || null),
  status: z.enum(["active", "inactive", "archived"]).default("active"),
  min_stock: z.coerce.number().int().min(0).max(1_000_000).default(0),
  track_inventory: z.boolean().default(true),
  eligible_levels: z.array(z.enum(LEVELS)).min(1, "Choose at least one school level"),
});

const createSchema = productSchema.extend({
  opening_stock: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export type ProductInput = z.input<typeof createSchema>;

function refresh() {
  revalidatePath("/products");
  revalidatePath("/pos");
  after(runSheetSyncSafely);
}

export async function createProduct(input: ProductInput): Promise<ActionResult<{ id: string }>> {
  try {
    await assertAdmin();
    const d = createSchema.parse(input);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_product", {
      p_name: d.name,
      p_price_fils: d.price,
      p_sku: d.sku,
      p_description: d.description,
      p_category_id: d.category_id,
      p_image_path: d.image_path,
      p_status: d.status,
      p_min_stock: d.min_stock,
      p_track_inventory: d.track_inventory,
      p_opening_stock: d.track_inventory ? d.opening_stock : 0,
      p_eligible_levels: d.eligible_levels,
    });
    if (error) return fail(error);
    refresh();
    return ok({ id: data as string });
  } catch (e) {
    return fail(e);
  }
}

export async function updateProduct(id: string, input: Omit<ProductInput, "opening_stock">): Promise<ActionResult> {
  try {
    await assertAdmin();
    z.string().uuid().parse(id);
    const d = productSchema.parse(input);
    const supabase = await createClient();
    const { error } = await supabase
      .from("products")
      .update({
        name: d.name, sku: d.sku, description: d.description, category_id: d.category_id, price_fils: d.price,
        image_path: d.image_path, status: d.status, min_stock: d.min_stock, track_inventory: d.track_inventory,
        eligible_levels: d.eligible_levels,
      })
      .eq("id", id);
    if (error) return fail(error);
    refresh();
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}

export async function setProductStatus(ids: string[], status: "active" | "inactive" | "archived"): Promise<ActionResult> {
  try {
    await assertAdmin();
    z.array(z.string().uuid()).min(1).max(500).parse(ids);
    z.enum(["active", "inactive", "archived"]).parse(status);
    const supabase = await createClient();
    const { error } = await supabase.from("products").update({ status }).in("id", ids);
    if (error) return fail(error);
    refresh();
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}

/** Permanently delete. Only possible for products that were never sold (FK-protected). */
export async function deleteProduct(id: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    z.string().uuid().parse(id);
    const supabase = await createClient();
    const { count } = await supabase.from("inventory_movements").select("id", { count: "exact", head: true }).eq("product_id", id);
    if ((count ?? 0) > 0) {
      return { ok: false, error: "This product has stock or sales history, so it can't be deleted. Archive it instead." };
    }
    const { error } = await supabase.from("products").delete().eq("id", id);
    if (error) return fail(error);
    refresh();
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}

const importRow = z.object({
  name: z.string(),
  sku: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  price: z.string(),
  description: z.string().optional().nullable(),
  opening_stock: z.string().optional().nullable(),
  min_stock: z.string().optional().nullable(),
  status: z.string().optional().nullable(),
  track_inventory: z.string().optional().nullable(),
  levels: z.string().optional().nullable(),
});

export type ImportRow = z.infer<typeof importRow>;

function parseBool(v: string | null | undefined, dflt: boolean) {
  if (v === null || v === undefined || v.trim() === "") return dflt;
  return /^(y|yes|true|1)$/i.test(v.trim());
}

function parseLevels(v: string | null | undefined): (typeof LEVELS)[number][] {
  if (!v || !v.trim() || /^all$/i.test(v.trim())) return [...LEVELS];
  const out = new Set<(typeof LEVELS)[number]>();
  for (const part of v.toLowerCase().split(/[,;|/]+/)) {
    const p = part.trim();
    if (p.startsWith("elem")) out.add("elementary");
    else if (p.startsWith("mid")) out.add("middle");
    else if (p.startsWith("high")) out.add("high");
  }
  return out.size ? [...out] : [...LEVELS];
}

/** CSV import: creates new products and updates existing ones matched by SKU. */
export async function importProducts(rows: ImportRow[]): Promise<ActionResult<{ created: number; updated: number; errors: string[] }>> {
  try {
    await assertAdmin();
    const parsed = z.array(importRow).max(2000, "Import at most 2000 rows at a time").parse(rows);
    const supabase = await createClient();
    const { data: cats } = await supabase.from("categories").select("id, name");
    const catByName = new Map((cats ?? []).map((c) => [c.name.toLowerCase(), c.id as string]));
    let created = 0;
    let updated = 0;
    const errors: string[] = [];

    for (const [i, r] of parsed.entries()) {
      const line = i + 2;
      try {
        let category_id: string | null = null;
        const catName = r.category?.trim();
        if (catName) {
          category_id = catByName.get(catName.toLowerCase()) ?? null;
          if (!category_id) {
            const { data, error } = await supabase.from("categories").insert({ name: catName }).select("id").single();
            if (error) throw error;
            category_id = data.id;
            catByName.set(catName.toLowerCase(), data.id);
          }
        }
        const status = (r.status?.trim().toLowerCase() || "active") as "active" | "inactive" | "archived";
        const base = productSchema.parse({
          name: r.name,
          sku: r.sku,
          description: r.description,
          category_id,
          price: r.price,
          status: ["active", "inactive", "archived"].includes(status) ? status : "active",
          min_stock: r.min_stock?.trim() || 0,
          track_inventory: parseBool(r.track_inventory, true),
          eligible_levels: parseLevels(r.levels),
        });
        const existing = base.sku
          ? (await supabase.from("products").select("id").ilike("sku", base.sku.replace(/[%_]/g, "\\$&")).maybeSingle()).data
          : null;
        if (existing) {
          const { error } = await supabase.from("products").update({
            name: base.name, description: base.description, category_id: base.category_id, price_fils: base.price,
            status: base.status, min_stock: base.min_stock, track_inventory: base.track_inventory, eligible_levels: base.eligible_levels,
          }).eq("id", existing.id);
          if (error) throw error;
          updated++;
        } else {
          const opening = Number.parseInt(r.opening_stock?.trim() || "0", 10);
          const { error } = await supabase.rpc("create_product", {
            p_name: base.name, p_price_fils: base.price, p_sku: base.sku, p_description: base.description,
            p_category_id: base.category_id, p_image_path: null, p_status: base.status, p_min_stock: base.min_stock,
            p_track_inventory: base.track_inventory, p_opening_stock: base.track_inventory && opening > 0 ? opening : 0,
            p_eligible_levels: base.eligible_levels,
          });
          if (error) throw error;
          created++;
        }
      } catch (e) {
        errors.push(`Row ${line} (${r.name || "no name"}): ${fail(e).error}`);
      }
    }
    refresh();
    return ok({ created, updated, errors });
  } catch (e) {
    return fail(e);
  }
}

// ---------------- Categories ----------------
const categorySchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  description: z.string().trim().max(300).optional().nullable().transform((v) => v || null),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour"),
  sort_order: z.coerce.number().int().min(0).max(1000).default(0),
  is_active: z.boolean().default(true),
});
export type CategoryInput = z.input<typeof categorySchema>;

export async function saveCategory(id: string | null, input: CategoryInput): Promise<ActionResult> {
  try {
    await assertAdmin();
    const d = categorySchema.parse(input);
    const supabase = await createClient();
    const { error } = id
      ? await supabase.from("categories").update(d).eq("id", z.string().uuid().parse(id))
      : await supabase.from("categories").insert(d);
    if (error) return fail(error);
    revalidatePath("/products", "layout");
    revalidatePath("/pos");
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    const supabase = await createClient();
    const { error } = await supabase.from("categories").delete().eq("id", z.string().uuid().parse(id));
    if (error) return fail(error);
    revalidatePath("/products", "layout");
    revalidatePath("/pos");
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}

// ---------------- Inventory ----------------
const adjustSchema = z.object({
  product_id: z.string().uuid(),
  type: z.enum(["restock", "adjustment", "correction"]),
  quantity: z.coerce.number().int().min(-1_000_000).max(1_000_000),
  reason: z.string().trim().min(2, "Give a short reason").max(300),
});
export type AdjustInput = z.input<typeof adjustSchema>;

export async function adjustStock(input: AdjustInput): Promise<ActionResult<{ quantity: number }>> {
  try {
    await assertAdmin();
    const d = adjustSchema.parse(input);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("adjust_inventory", {
      p_product_id: d.product_id, p_type: d.type, p_quantity: d.quantity, p_reason: d.reason,
    });
    if (error) return fail(error);
    revalidatePath("/products", "layout");
    revalidatePath("/pos");
    after(runSheetSyncSafely);
    return ok({ quantity: data as number });
  } catch (e) {
    return fail(e);
  }
}

const stockCountSchema = z.object({
  product_id: z.string().uuid(),
  count: z.coerce.number().int().min(0, "Stock can't be below 0").max(1_000_000),
});

/**
 * Sets the on-hand count for a product (a stock correction), turning on stock
 * counting first if the product was a service. Used by the cashier and products screens.
 */
export async function setStockCount(input: z.input<typeof stockCountSchema>): Promise<ActionResult<{ quantity: number }>> {
  try {
    await assertAdmin();
    const d = stockCountSchema.parse(input);
    const supabase = await createClient();
    const { data: product, error: e1 } = await supabase.from("products").select("track_inventory").eq("id", d.product_id).maybeSingle();
    if (e1) return fail(e1);
    if (!product) return { ok: false, error: "Product not found." };
    if (!product.track_inventory) {
      const { error } = await supabase.from("products").update({ track_inventory: true }).eq("id", d.product_id);
      if (error) return fail(error);
    }
    const { data, error } = await supabase.rpc("adjust_inventory", {
      p_product_id: d.product_id, p_type: "correction", p_quantity: d.count, p_reason: "Stock count updated",
    });
    if (error) return fail(error);
    revalidatePath("/products", "layout");
    revalidatePath("/pos");
    after(runSheetSyncSafely);
    return ok({ quantity: data as number });
  } catch (e) {
    return fail(e);
  }
}

/** Turns stock counting off (the item becomes an unlimited service). */
export async function stopCountingStock(productId: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    const id = z.string().uuid().parse(productId);
    const supabase = await createClient();
    const { error } = await supabase.from("products").update({ track_inventory: false }).eq("id", id);
    if (error) return fail(error);
    refresh();
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}
