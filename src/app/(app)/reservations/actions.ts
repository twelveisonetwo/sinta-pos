"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/errors";

const createSchema = z.object({
  productId: z.string().uuid("Choose a service"),
  quantity: z.coerce.number().int().min(1).max(50).default(1),
  name: z.string().trim().min(1, "Enter the student's name").max(120),
  grade: z.string().trim().max(40).optional().nullable(),
  section: z.string().trim().max(40).optional().nullable(),
  scheduledAt: z.string().datetime({ offset: true }).optional().nullable(),
  holdMinutes: z.coerce.number().int().min(5).max(60 * 24 * 14),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function createReservation(input: z.input<typeof createSchema>): Promise<ActionResult<{ id: string }>> {
  try {
    await assertUser();
    const d = createSchema.parse(input);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_reservation", {
      p_product_id: d.productId, p_customer_name: d.name, p_customer_grade: d.grade || null,
      p_customer_section: d.section || null, p_scheduled_at: d.scheduledAt || null,
      p_hold_minutes: d.holdMinutes, p_quantity: d.quantity, p_notes: d.notes || null,
    });
    if (error) return fail(error);
    revalidatePath("/reservations");
    return ok({ id: data as string });
  } catch (e) {
    return fail(e);
  }
}

const updateSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["done", "cancel", "extend"]),
  reason: z.string().trim().max(300).optional().nullable(),
  extraMinutes: z.coerce.number().int().min(5).max(60 * 24 * 14).optional().nullable(),
});

export async function updateReservation(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  try {
    await assertUser();
    const d = updateSchema.parse(input);
    const supabase = await createClient();
    const { error } = await supabase.rpc("update_reservation", {
      p_id: d.id, p_action: d.action, p_reason: d.reason || null, p_extra_minutes: d.extraMinutes ?? null,
    });
    if (error) return fail(error);
    revalidatePath("/reservations");
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}
