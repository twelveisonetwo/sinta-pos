import {
  HEADERS, MONEY_COLUMNS, SALES_KEY_COLUMN, TABS, dailyRow, dailyTotalRow, monthlyTotalRow, inventoryRow, monthlyRow, productRow, saleRow,
} from "./layout";
import type { SheetConnection, SyncJob, SyncStore } from "./store";
import type { Cell, SheetsApi } from "./types";

export interface SyncSummary {
  status: "idle" | "not_connected" | "busy" | "synced" | "failed";
  processed: number;
  appended: number;
  error?: string;
}

/** Exponential backoff: 30s, 1m, 2m, 4m ... capped at 1 hour. */
export function backoffMs(attempt: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempt - 1), 3_600_000);
}

/** Creates missing tabs, header rows, frozen header and 0.000 money format. Idempotent. */
export async function ensureTabs(api: SheetsApi): Promise<void> {
  const { sheets } = await api.getSheets();
  const existing = new Map(sheets.map((s) => [s.title, s.sheetId]));
  const missing = (Object.keys(TABS) as (keyof typeof TABS)[]).filter((k) => !existing.has(TABS[k]));
  if (missing.length === 0) return;
  await api.batchUpdate(missing.map((k) => ({ addSheet: { properties: { title: TABS[k], gridProperties: { frozenRowCount: 1 } } } })));
  const after = new Map((await api.getSheets()).sheets.map((s) => [s.title, s.sheetId]));
  const requests: object[] = [];
  for (const k of missing) {
    const sheetId = after.get(TABS[k]);
    if (sheetId === undefined) continue;
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
        cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.88, green: 0.95, blue: 0.94 } } },
        fields: "userEnteredFormat(textFormat,backgroundColor)",
      },
    });
    for (const col of MONEY_COLUMNS[k]) {
      requests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
          cell: { userEnteredFormat: { numberFormat: { type: "NUMBER", pattern: "0.000" } } },
          fields: "userEnteredFormat.numberFormat",
        },
      });
    }
    await api.replace(TABS[k], [HEADERS[k]]);
  }
  await api.batchUpdate(requests);
}

async function rewriteSummaryTabs(api: SheetsApi, store: SyncStore) {
  const [products, inventory, daily, monthly] = await Promise.all([
    store.productRows(), store.inventoryRows(), store.dailyRows(), store.monthlyRows(),
  ]);
  await api.replace(TABS.products, [HEADERS.products, ...products.map(productRow)]);
  await api.replace(TABS.inventory, [HEADERS.inventory, ...inventory.map(inventoryRow)]);
  await api.replace(TABS.daily, [HEADERS.daily, ...daily.map(dailyRow), [], dailyTotalRow(daily)]);
  await api.replace(TABS.monthly, [HEADERS.monthly, ...monthly.map(monthlyRow), [], monthlyTotalRow(monthly)]);
}

/**
 * Appends sale / refund lines that are not in the sheet yet. The last column
 * holds a stable line id, so retries and duplicate events never add a row twice.
 */
async function appendSaleLines(api: SheetsApi, store: SyncStore, saleIds: string[], refundIds: string[]): Promise<number> {
  if (saleIds.length === 0 && refundIds.length === 0) return 0;
  const lines = await store.saleLines(saleIds, refundIds);
  if (lines.length === 0) return 0;
  const existing = new Set(await api.getColumn(`'${TABS.sales}'!${SALES_KEY_COLUMN}2:${SALES_KEY_COLUMN}`));
  const rows: Cell[][] = lines.filter((l) => !existing.has(l.line_key)).map(saleRow);
  await api.append(`'${TABS.sales}'!A1`, rows);
  return rows.length;
}

async function fullSync(api: SheetsApi, store: SyncStore): Promise<number> {
  const lines = await store.saleLines(null, null);
  await api.replace(TABS.sales, [HEADERS.sales, ...lines.map(saleRow)]);
  await rewriteSummaryTabs(api, store);
  return lines.length;
}

/**
 * Processes the persistent Google Sheets queue. Supabase stays the source of
 * truth: jobs were written in the same transaction as each sale or change, so
 * nothing is lost if Google is unavailable. Failed jobs retry with backoff.
 */
export async function processSheetQueue(
  store: SyncStore,
  apiFor: (conn: SheetConnection) => SheetsApi,
  opts: { batchSize?: number; maxBatches?: number } = {},
): Promise<SyncSummary> {
  const conn = await store.activeConnection();
  if (!conn) return { status: "not_connected", processed: 0, appended: 0 };
  const locked = await store.acquireLock(120);
  if (!locked) return { status: "busy", processed: 0, appended: 0 };

  const api = apiFor(conn);
  let processed = 0;
  let appended = 0;
  try {
    for (let batch = 0; batch < (opts.maxBatches ?? 5); batch++) {
      const jobs = await store.claimJobs(opts.batchSize ?? 50);
      if (jobs.length === 0) break;
      try {
        await ensureTabs(api);
        if (jobs.some((j) => j.event_type === "full_sync")) {
          appended += await fullSync(api, store);
          await store.updateConnection(conn.id, { last_full_sync_at: new Date().toISOString() });
        } else {
          const ids = (t: string) => [...new Set(jobs.filter((j) => j.event_type === t && j.entity_id).map((j) => j.entity_id!))];
          appended += await appendSaleLines(api, store, ids("sale_completed"), ids("refund_recorded"));
          await rewriteSummaryTabs(api, store);
        }
        await store.markSucceeded(jobs.map((j) => j.id));
        processed += jobs.length;
        await store.updateConnection(conn.id, {
          status: "connected", last_error: null, last_successful_sync_at: new Date().toISOString(),
        });
        await store.log("info", `Synced ${jobs.length} change(s) to Google Sheets`, {
          events: jobs.map((j) => j.event_type),
        });
      } catch (e) {
        await failJobs(store, conn, jobs, e);
        return { status: "failed", processed, appended, error: errorMessage(e) };
      }
    }
    return { status: processed ? "synced" : "idle", processed, appended };
  } finally {
    await store.releaseLock(conn.id).catch(() => {});
  }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function failJobs(store: SyncStore, conn: SheetConnection, jobs: SyncJob[], e: unknown) {
  const message = errorMessage(e);
  const now = Date.now();
  await store.markFailed(jobs.map((j) => ({
    id: j.id,
    status: j.attempts >= j.max_attempts ? "dead" : "failed",
    nextAttemptAt: new Date(now + backoffMs(j.attempts)),
    error: message,
  })));
  await store.updateConnection(conn.id, { status: "error", last_error: message.slice(0, 2000) });
  for (const j of jobs) await store.log("error", message, { event: j.event_type, attempt: j.attempts }, j.id);
}

/** Entry point used after checkout and by the cron route. Never throws. */
export async function runSheetSyncSafely(): Promise<SyncSummary> {
  try {
    const { googleCredentials } = await import("@/lib/env");
    if (!googleCredentials() || !(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)) {
      return { status: "not_connected", processed: 0, appended: 0 };
    }
    const [{ createAdminClient }, { supabaseSyncStore }, { googleSheetsApi }] = await Promise.all([
      import("@/lib/supabase/admin"), import("./supabase-store"), import("./google"),
    ]);
    return await processSheetQueue(supabaseSyncStore(createAdminClient()), (c) => googleSheetsApi(c.spreadsheet_id));
  } catch (e) {
    console.error("[sheets] sync failed", e);
    return { status: "failed", processed: 0, appended: 0, error: errorMessage(e) };
  }
}
