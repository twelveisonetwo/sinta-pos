import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { processSheetQueue } from "@/lib/sheets/worker";
import { HEADERS, TABS } from "@/lib/sheets/layout";
import { asUser, createUser, pool, productBySku, sql } from "./helpers";
import { pgSyncStore } from "./pg-sync-store";
import { FakeSheets } from "./fake-sheets";

let admin: string;
const sheet = new FakeSheets();
const run = () => processSheetQueue(pgSyncStore, () => sheet);

async function sell(sku: string, qty: number, received: number) {
  const p = await productBySku(sku);
  return asUser(admin, async (c) => (await c.query(
    "select complete_sale($1, $2::jsonb, $3, 0, null, 'Mariam', 'Grade 10', '10A') r",
    [randomUUID(), JSON.stringify([{ product_id: p.id, quantity: qty }]), received])).rows[0].r);
}

beforeAll(async () => {
  const [a] = await sql<{ id: string }>("select p.id from profiles p join roles r on r.id = p.role_id where r.key = 'admin' limit 1");
  admin = a?.id ?? (await createUser("sync-admin@school.test"));
  await sql("update spreadsheet_connections set is_active = false");
  await sql("update spreadsheet_sync_jobs set status = 'succeeded'");
  await asUser(admin, (c) => c.query(
    "insert into spreadsheet_connections (spreadsheet_id, status) values ('1SyncTestSheetIdAbCdEfGhIjKlMnOp', 'connected')"));
  await asUser(admin, (c) => c.query("select request_full_sheet_sync()"));
});

afterAll(async () => {
  await pool.end();
});

describe("Google Sheets synchronization", () => {
  it("creates the five tabs with headers and mirrors everything on a full sync", async () => {
    const res = await run();
    expect(res.status).toBe("synced");
    for (const k of Object.keys(TABS) as (keyof typeof TABS)[]) {
      expect(sheet.tabs.get(TABS[k])![0]).toEqual(HEADERS[k]);
    }
    const products = sheet.rows(TABS.products);
    expect(products.length).toBeGreaterThanOrEqual(18);
    const nails = products.find((r) => r[2] === "NAIL-01")!;
    expect(nails[4]).toBe("0.600");
    expect(nails[8]).toBe("Elementary");
  });

  it("appends a completed sale with student, cash in and cash out", async () => {
    const before = sheet.rows(TABS.sales).length;
    const sale = await sell("HAIR-02", 2, 5000); // 3.000, change 2.000
    const res = await run();
    expect(res.status).toBe("synced");
    const rows = sheet.rows(TABS.sales);
    expect(rows.length).toBe(before + 1);
    const row = rows.at(-1)!;
    const col = (h: string) => row[HEADERS.sales.indexOf(h)];
    expect(col("Receipt Number")).toBe(sale.receipt_number);
    expect(col("Student Name")).toBe("Mariam");
    expect(col("Grade")).toBe("Grade 10");
    expect(col("Section")).toBe("10A");
    expect(col("Level")).toBe("High school");
    expect(col("Quantity")).toBe(2);
    expect(col("Unit Price")).toBe("1.500");
    expect(col("Grand Total")).toBe("3.000");
    expect(col("Amount Received (Cash In)")).toBe("5.000");
    expect(col("Change (Cash Out)")).toBe("2.000");
    expect(col("Status")).toBe("Paid");
    // daily tab reflects the sale
    expect(sheet.rows(TABS.daily).length).toBeGreaterThan(0);
  });

  it("never duplicates rows when the same sale is processed again", async () => {
    const sale = await sell("HAIR-01", 1, 1000);
    await run();
    const count = () => sheet.rows(TABS.sales).filter((r) => r[1] === sale.sale_id).length;
    expect(count()).toBe(1);
    // Simulate a duplicate event / crash-after-append: re-queue the same sale.
    await sql("update spreadsheet_sync_jobs set status = 'pending', next_attempt_at = now() where idempotency_key = $1", [`sale:${sale.sale_id}`]);
    await run();
    expect(count()).toBe(1);
  });

  it("keeps the sale safe when Google is down, then retries and catches up", async () => {
    const sale = await sell("HAIR-03", 1, 1000);
    sheet.failNext = 100;
    const res = await run();
    expect(res.status).toBe("failed");
    sheet.failNext = 0;
    const [job] = await sql<{ status: string; attempts: number; last_error: string }>(
      "select status, attempts, last_error from spreadsheet_sync_jobs where idempotency_key = $1", [`sale:${sale.sale_id}`]);
    expect(job.status).toBe("failed");
    expect(job.last_error).toMatch(/503/);
    const [conn] = await sql<{ status: string }>("select status from spreadsheet_connections where is_active");
    expect(conn.status).toBe("error");
    expect(await sql("select 1 from sales where id = $1", [sale.sale_id])).toHaveLength(1); // sale still saved
    expect((await sql("select 1 from spreadsheet_sync_logs where level = 'error'")).length).toBeGreaterThan(0);

    // Not due yet: backoff respected.
    expect((await run()).status).toBe("idle");
    // Admin presses "Retry failed jobs".
    await asUser(admin, (c) => c.query("select retry_sheet_jobs()"));
    expect((await run()).status).toBe("synced");
    expect(sheet.rows(TABS.sales).filter((r) => r[1] === sale.sale_id)).toHaveLength(1);
    const [conn2] = await sql<{ status: string; last_successful_sync_at: Date }>(
      "select status, last_successful_sync_at from spreadsheet_connections where is_active");
    expect(conn2.status).toBe("connected");
    expect(conn2.last_successful_sync_at).not.toBeNull();
  });

  it("marks a job dead after too many failed attempts", async () => {
    const sale = await sell("HAIR-04", 1, 1000);
    await sql("update spreadsheet_sync_jobs set max_attempts = 1 where idempotency_key = $1", [`sale:${sale.sale_id}`]);
    sheet.failNext = 100;
    await run();
    sheet.failNext = 0;
    const [job] = await sql<{ status: string }>("select status from spreadsheet_sync_jobs where idempotency_key = $1", [`sale:${sale.sale_id}`]);
    expect(job.status).toBe("dead");
    await asUser(admin, (c) => c.query("select retry_sheet_jobs()"));
    await run();
    expect(sheet.rows(TABS.sales).filter((r) => r[1] === sale.sale_id)).toHaveLength(1);
  });

  it("mirrors refunds as negative rows and updates the catalogue on price changes", async () => {
    const sale = await sell("HAIR-05", 2, 3000);
    const [item] = await sql<{ id: string }>("select id from sale_items where sale_id = $1", [sale.sale_id]);
    await asUser(admin, (c) => c.query("select record_refund($1, $2::jsonb, 'Unhappy', false)",
      [sale.sale_id, JSON.stringify([{ sale_item_id: item.id, quantity: 1 }])]));
    const p = await productBySku("BRAC-02");
    await asUser(admin, (c) => c.query("update products set price_fils = 450 where id = $1", [p.id]));
    await run();
    const refundRow = sheet.rows(TABS.sales).find((r) => r[1] === sale.sale_id && r[HEADERS.sales.indexOf("Record Type")] === "Refund")!;
    expect(refundRow[HEADERS.sales.indexOf("Quantity")]).toBe(-1);
    expect(refundRow[HEADERS.sales.indexOf("Grand Total")]).toBe("-1.500");
    expect(sheet.rows(TABS.products).find((r) => r[2] === "BRAC-02")![4]).toBe("0.450");
  });

  it("only one worker writes at a time", async () => {
    const [a, b] = await Promise.all([run(), run()]);
    expect([a.status, b.status]).toContain("busy");
  });

  it("does nothing when no spreadsheet is connected", async () => {
    await sql("update spreadsheet_connections set is_active = false");
    expect((await run()).status).toBe("not_connected");
  });
});
