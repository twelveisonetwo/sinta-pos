"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/errors";
import { runSheetSyncSafely } from "@/lib/sheets/worker";

const refundSchema = z.object({
  saleId: z.string().uuid(),
  items: z.array(z.object({ sale_item_id: z.string().uuid(), quantity: z.number().int().min(1) })).min(1, "Choose at least one item"),
  reason: z.string().trim().min(3, "Give a reason (at least 3 characters)").max(500),
  restock: z.boolean(),
});

export async function refundSale(input: z.input<typeof refundSchema>): Promise<ActionResult<{ refundNumber: string; amountFils: number }>> {
  try {
    await assertAdmin();
    const d = refundSchema.parse(input);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("record_refund", {
      p_sale_id: d.saleId, p_items: d.items, p_reason: d.reason, p_restock: d.restock,
    });
    if (error) return fail(error);
    revalidatePath(`/sales/${d.saleId}`);
    revalidatePath("/sales");
    after(runSheetSyncSafely);
    const r = data as { refund_number: string; amount_fils: number };
    return ok({ refundNumber: r.refund_number, amountFils: Number(r.amount_fils) });
  } catch (e) {
    return fail(e);
  }
}

export async function voidSale(saleId: string, reason: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    const id = z.string().uuid().parse(saleId);
    const why = z.string().trim().min(3, "Give a reason (at least 3 characters)").max(500).parse(reason);
    const supabase = await createClient();
    const { error } = await supabase.rpc("void_sale", { p_sale_id: id, p_reason: why });
    if (error) return fail(error);
    revalidatePath(`/sales/${id}`);
    revalidatePath("/sales");
    after(runSheetSyncSafely);
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}
