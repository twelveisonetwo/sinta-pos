import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AppSettings } from "@/lib/types";

export const DEFAULT_SETTINGS: AppSettings = {
  business: { name: "Glam Glow Go", address: "", phone: "", vat_number: "", receipt_footer: "Thank you for your purchase!" },
  tax: { enabled: false, rate_bp: 1000, inclusive: true, label: "VAT" },
  inventory: { allow_negative_stock: false },
  pos: { quick_cash_fils: [500, 1000, 5000, 10000, 20000], allow_cashier_discount: true, timezone: "Asia/Bahrain" },
  school: { require_student_info: true, grades: [] },
};

export async function getSettings(): Promise<AppSettings> {
  const supabase = await createClient();
  const { data } = await supabase.from("application_settings").select("key, value");
  const out = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, unknown>;
  for (const row of data ?? []) {
    if (row.key in out) out[row.key] = { ...(out[row.key] as object), ...(row.value as object) };
  }
  return out as unknown as AppSettings;
}
