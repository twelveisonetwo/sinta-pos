import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface SalesFilters {
  q?: string;
  from?: string; // YYYY-MM-DD (Bahrain)
  to?: string;
  status?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Bahrain is UTC+3 all year (no daylight saving).
export const dayStart = (d: string) => `${d}T00:00:00+03:00`;
export const dayEnd = (d: string) => `${d}T23:59:59.999+03:00`;

export function readFilters(sp: Record<string, string | string[] | undefined>): SalesFilters {
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  return {
    q: one("q")?.slice(0, 80),
    from: one("from") && DATE.test(one("from")!) ? one("from") : undefined,
    to: one("to") && DATE.test(one("to")!) ? one("to") : undefined,
    status: ["completed", "partially_refunded", "refunded", "voided"].includes(one("status") ?? "") ? one("status") : undefined,
  };
}

/** Builds a sales query with the shared filters. RLS limits cashiers to their own sales. */
export function salesQuery(supabase: SupabaseClient, f: SalesFilters, select: string, count = false) {
  let query = supabase.from("sales").select(select, count ? { count: "exact" } : undefined);
  if (f.from) query = query.gte("created_at", dayStart(f.from));
  if (f.to) query = query.lte("created_at", dayEnd(f.to));
  if (f.status) query = query.eq("status", f.status);
  if (f.q) {
    const s = f.q.replace(/[%_,()\\]/g, " ").trim();
    if (s) query = query.or(`receipt_number.ilike.%${s}%,customer_name.ilike.%${s}%,customer_section.ilike.%${s}%,customer_grade.ilike.%${s}%`);
  }
  return query.order("created_at", { ascending: false });
}
