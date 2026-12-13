import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv, serviceRoleKey } from "@/lib/env";

/**
 * Service-role client. Bypasses RLS. Only use on the server AFTER checking
 * the caller is allowed (requireAdmin) or from the authenticated cron worker.
 */
export function createAdminClient() {
  const { url } = publicEnv();
  return createClient(url, serviceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
