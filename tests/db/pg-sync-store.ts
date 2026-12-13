import type { SyncStore } from "@/lib/sheets/store";
import { asService } from "./helpers";

const q = async (text: string, params: unknown[] = []) => asService(async (c) => (await c.query(text, params)).rows);

/** SyncStore backed by the local test database through the service role. */
export const pgSyncStore: SyncStore = {
  async activeConnection() {
    return (await q("select id, spreadsheet_id from spreadsheet_connections where is_active"))[0] ?? null;
  },
  async acquireLock(s) {
    return (await q("select acquire_sheet_sync_lock($1) id", [s]))[0].id;
  },
  async releaseLock(id) {
    await q("select release_sheet_sync_lock($1)", [id]);
  },
  async claimJobs(limit) {
    return q("select * from claim_sheet_jobs($1)", [limit]);
  },
  productRows: () => q("select * from sheet_product_rows()"),
  inventoryRows: () => q("select * from sheet_inventory_rows()"),
  saleLines: (s, r) => q("select * from sheet_sale_lines($1, $2)", [s, r]),
  dailyRows: () => q("select day::text as day, transactions, items_sold, gross_fils, discount_fils, tax_fils, refunds_fils, net_fils from sheet_daily_rows()"),
  monthlyRows: () => q("select * from sheet_monthly_rows()"),
  async markSucceeded(ids) {
    await q("update spreadsheet_sync_jobs set status = 'succeeded', completed_at = now(), locked_at = null where id = any($1)", [ids]);
  },
  async markFailed(jobs) {
    for (const j of jobs)
      await q("update spreadsheet_sync_jobs set status = $2, next_attempt_at = $3, last_error = $4, locked_at = null where id = $1",
        [j.id, j.status, j.nextAttemptAt, j.error]);
  },
  async updateConnection(id, patch) {
    const keys = Object.keys(patch);
    await q(`update spreadsheet_connections set ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} where id = $1`,
      [id, ...keys.map((k) => patch[k])]);
  },
  async log(level, message, details = {}, jobId = null) {
    await q("insert into spreadsheet_sync_logs (level, message, details, job_id) values ($1, $2, $3, $4)", [level, message, details, jobId]);
  },
};
