"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { runSheetSyncSafely } from "@/lib/sheets/worker";

const checkoutSchema = z.object({
  idempotencyKey: z.string().uuid(),
  items: z
    .array(z.object({ product_id: z.string().uuid(), quantity: z.number().int().min(1).max(10000) }))
    .min(1, "The cart is empty")
    .max(200),
  amountReceivedFils: z.number().int().min(0).max(1_000_000_000),
  discountFils: z.number().int().min(0).max(1_000_000_000),
  expectedTotalFils: z.number().int().min(0),
  customerName: z.string().trim().max(120).optional().nullable(),
  customerGrade: z.string().trim().max(40).optional().nullable(),
  customerSection: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  reservationId: z.string().uuid().optional().nullable(),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export interface CheckoutResult {
  saleId: string;
  receiptNumber: string;
  totalFils: number;
  changeFils: number;
  duplicate: boolean;
  reservationWarning?: string;
}

const CHECKOUT_ERRORS: Record<string, string> = {
  P0005: "The amount received is less than the total.",
  P0004: "Prices changed since this cart was loaded. The product list has been refreshed; please check the total.",
};

export async function completeSale(input: CheckoutInput): Promise<ActionResult<CheckoutResult> & { code?: string }> {
  try {
    const user = await assertUser();
    if (!rateLimit(`checkout:${user.id}`, 30, 60_000)) {
      return { ok: false, error: "Too many checkouts in a short time. Please wait a moment." };
    }
    const data = checkoutSchema.parse(input);
    const supabase = await createClient();
    const { data: result, error } = await supabase.rpc("complete_sale", {
      p_idempotency_key: data.idempotencyKey,
      p_items: data.items,
      p_amount_received_fils: data.amountReceivedFils,
      p_discount_fils: data.discountFils,
      p_expected_total_fils: data.expectedTotalFils,
      p_customer_name: data.customerName || null,
      p_customer_grade: data.customerGrade || null,
      p_customer_section: data.customerSection || null,
      p_notes: data.notes || null,
    });
    if (error) {
      const msg = (error.code && CHECKOUT_ERRORS[error.code]) || fail(error).error;
      if (error.code === "P0004" || error.code === "P0002") revalidatePath("/pos");
      return { ok: false, error: msg, code: error.code };
    }
    const r = result as { sale_id: string; receipt_number: string; total_fils: number; change_fils: number; duplicate: boolean };
    // Paying for a reservation: link the sale to it (the sale itself is already safe).
    let reservationWarning: string | undefined;
    if (data.reservationId) {
      const { error: rErr } = await supabase.rpc("mark_reservation_paid", { p_id: data.reservationId, p_sale_id: r.sale_id });
      if (rErr) reservationWarning = `Sale saved, but the reservation was not updated: ${fail(rErr).error}`;
      revalidatePath("/reservations");
    }
    // Sale is committed in Supabase. Now mirror it to Google Sheets in the background.
    after(runSheetSyncSafely);
    revalidatePath("/pos");
    return ok({
      saleId: r.sale_id,
      receiptNumber: r.receipt_number,
      totalFils: Number(r.total_fils),
      changeFils: Number(r.change_fils),
      duplicate: r.duplicate,
      reservationWarning,
    });
  } catch (e) {
    return fail(e);
  }
}
