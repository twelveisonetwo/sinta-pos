"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/errors";

const schemas = {
  business: z.object({
    name: z.string().trim().min(1).max(120),
    address: z.string().trim().max(300),
    phone: z.string().trim().max(40),
    vat_number: z.string().trim().max(40),
    receipt_footer: z.string().trim().max(300),
  }),
  tax: z.object({
    enabled: z.boolean(),
    rate_bp: z.number().int().min(0).max(10000),
    inclusive: z.boolean(),
    label: z.string().trim().min(1).max(20),
  }),
  inventory: z.object({ allow_negative_stock: z.boolean() }),
  pos: z.object({
    quick_cash_fils: z.array(z.number().int().min(1).max(1_000_000)).max(8),
    allow_cashier_discount: z.boolean(),
    timezone: z.literal("Asia/Bahrain"),
  }),
  school: z.object({
    require_student_info: z.boolean(),
    grades: z.array(z.object({ grade: z.string().trim().min(1).max(40), level: z.enum(["elementary", "middle", "high"]) }))
      .min(1, "Add at least one grade").max(40)
      .refine((g) => new Set(g.map((x) => x.grade.toLowerCase())).size === g.length, "Grade names must be unique"),
  }),
};

export type SettingKey = keyof typeof schemas;

export async function saveSetting(key: SettingKey, value: unknown): Promise<ActionResult> {
  try {
    const me = await assertAdmin();
    const schema = schemas[key];
    if (!schema) return { ok: false, error: "Unknown setting" };
    const parsed = schema.parse(value);
    const supabase = await createClient();
    const { error, count } = await supabase
      .from("application_settings")
      .update({ value: parsed, updated_by: me.id }, { count: "exact" })
      .eq("key", key);
    if (error) return fail(error);
    if (!count) return { ok: false, error: "Setting not found" };
    revalidatePath("/", "layout");
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}
