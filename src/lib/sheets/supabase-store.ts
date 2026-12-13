import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SyncStore } from "./store";

function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export function supabaseSyncStore(db: SupabaseClient): SyncStore {
  return {
    async activeConnection() {
      const r = await db.from("spreadsheet_connections").select("id, spreadsheet_id").eq("is_active", true).maybeSingle();
      return must(r);
    },
    async acquireLock(seconds) {
      return must(await db.rpc("acquire_sheet_sync_lock", { p_seconds: seconds })) as string | null;
    },
    async releaseLock(id) {
      must(await db.rpc("release_sheet_sync_lock", { p_connection_id: id }));
    },
    async claimJobs(limit) {
      return must(await db.rpc("claim_sheet_jobs", { p_limit: limit })) ?? [];
    },
    async productRows() {
      return must(await db.rpc("sheet_product_rows")) ?? [];
    },
    async inventoryRows() {
      return must(await db.rpc("sheet_inventory_rows")) ?? [];
    },
    async saleLines(saleIds, refundIds) {
      return must(await db.rpc("sheet_sale_lines", { p_sale_ids: saleIds, p_refund_ids: refundIds })) ?? [];
    },
    async dailyRows() {
      return must(await db.rpc("sheet_daily_rows")) ?? [];
    },
    async monthlyRows() {
      return must(await db.rpc("sheet_monthly_rows")) ?? [];
    },
    async markSucceeded(ids) {
      if (!ids.length) return;
      must(await db.from("spreadsheet_sync_jobs")
        .update({ status: "succeeded", completed_at: new Date().toISOString(), last_error: null, locked_at: null })
        .in("id", ids));
    },
    async markFailed(jobs) {
      for (const j of jobs) {
        must(await db.from("spreadsheet_sync_jobs")
          .update({ status: j.status, next_attempt_at: j.nextAttemptAt.toISOString(), last_error: j.error.slice(0, 2000), locked_at: null })
          .eq("id", j.id));
      }
    },
    async updateConnection(id, patch) {
      must(await db.from("spreadsheet_connections").update(patch).eq("id", id));
    },
    async log(level, message, details = {}, jobId = null) {
      await db.from("spreadsheet_sync_logs").insert({ level, message: message.slice(0, 2000), details, job_id: jobId });
    },
  };
}
