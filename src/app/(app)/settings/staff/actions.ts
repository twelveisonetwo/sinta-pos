"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, ok, type ActionResult } from "@/lib/errors";

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  fullName: z.string().trim().min(1, "Name is required").max(120),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
  role: z.enum(["admin", "cashier"]),
});

export async function createStaff(input: z.input<typeof createSchema>): Promise<ActionResult> {
  try {
    await assertAdmin();
    const d = createSchema.parse(input);
    const admin = createAdminClient();
    const { error } = await admin.auth.admin.createUser({
      email: d.email,
      password: d.password,
      email_confirm: true,
      user_metadata: { full_name: d.fullName },
      app_metadata: { role: d.role },
    });
    if (error) return { ok: false, error: /already/i.test(error.message) ? "An account with that email already exists." : error.message };
    revalidatePath("/settings/staff");
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}

export async function updateStaff(id: string, patch: { fullName?: string; role?: "admin" | "cashier"; isActive?: boolean }): Promise<ActionResult> {
  try {
    const me = await assertAdmin();
    z.string().uuid().parse(id);
    const p = z.object({
      fullName: z.string().trim().min(1).max(120).optional(),
      role: z.enum(["admin", "cashier"]).optional(),
      isActive: z.boolean().optional(),
    }).parse(patch);
    if (id === me.id && (p.isActive === false || p.role === "cashier")) {
      return { ok: false, error: "You can't disable or demote your own account." };
    }
    const supabase = await createClient();
    const update: Record<string, unknown> = {};
    if (p.fullName !== undefined) update.full_name = p.fullName;
    if (p.isActive !== undefined) update.is_active = p.isActive;
    if (p.role) {
      const { data: role } = await supabase.from("roles").select("id").eq("key", p.role).single();
      update.role_id = role!.id;
    }
    const { error } = await supabase.from("profiles").update(update).eq("id", id);
    if (error) return fail(error);
    if (p.isActive !== undefined) {
      // Also block or unblock sign-in at the auth level.
      await createAdminClient().auth.admin.updateUserById(id, { ban_duration: p.isActive ? "none" : "876000h" });
    }
    revalidatePath("/settings/staff");
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}

export async function resetStaffPassword(id: string, password: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    z.string().uuid().parse(id);
    const pw = z.string().min(8, "Password must be at least 8 characters").max(72).parse(password);
    const { error } = await createAdminClient().auth.admin.updateUserById(id, { password: pw });
    if (error) return { ok: false, error: error.message };
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}
