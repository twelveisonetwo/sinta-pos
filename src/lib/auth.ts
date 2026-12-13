import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { CurrentUser, RoleKey } from "@/lib/types";

/** Reads the signed-in user and their role from the database (validated server-side). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  // Verified JWT claims (local signature check); the profile query below is still checked by RLS.
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return null;
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, is_active, roles(key)")
    .eq("id", userId)
    .maybeSingle();
  if (!profile || !profile.is_active) return null;
  const role = (profile.roles as unknown as { key: RoleKey } | null)?.key;
  if (!role) return null;
  return { id: profile.id, email: profile.email, fullName: profile.full_name || profile.email || "User", role };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/pos");
  return user;
}

export class AuthError extends Error {}

/** For server actions: throws instead of redirecting. */
export async function assertUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError("Your session has expired. Please sign in again.");
  return user;
}

export async function assertAdmin(): Promise<CurrentUser> {
  const user = await assertUser();
  if (user.role !== "admin") throw new AuthError("Only administrators can do this.");
  return user;
}
