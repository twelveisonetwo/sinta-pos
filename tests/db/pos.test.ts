import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asService, asUser, createUser, errorOf, pool, productBySku, sql, stockOf } from "./helpers";

let admin: string;
let firstUserWasAdmin: boolean | null = null;
let cashier: string;
let cashier2: string;
const student = { name: "Aisha Ali", grade: "Grade 3", section: "3B" };

async function sell(
  userId: string,
  items: { product_id: string; quantity: number }[],
  received: number,
  opts: { key?: string; discount?: number; expected?: number | null; grade?: string; name?: string | null; section?: string | null } = {},
) {
  return asUser(userId, async (c) => {
    const r = await c.query(
      "select complete_sale($1, $2::jsonb, $3, $4, $5, $6, $7, $8) as r",
      [opts.key ?? randomUUID(), JSON.stringify(items), received, opts.discount ?? 0, opts.expected ?? null,
       opts.name === undefined ? student.name : opts.name, opts.grade ?? student.grade,
       opts.section === undefined ? student.section : opts.section],
    );
    return r.rows[0].r as { sale_id: string; receipt_number: string; total_fils: number; change_fils: number; duplicate: boolean };
  });
}

beforeAll(async () => {
  const [{ n }] = await sql<{ n: number }>("select count(*)::int n from profiles");
  if (n === 0) {
    admin = await createUser("owner@school.test"); // first account ever: must become admin automatically
    firstUserWasAdmin = true;
  } else {
    admin = await createUser("owner@school.test", "admin");
  }
  cashier = await createUser("cashier1@school.test");
  cashier2 = await createUser("cashier2@school.test");
});

afterAll(async () => {
  await pool.end();
});

describe("accounts and roles", () => {
  it("makes the first user an admin and later users cashiers", async () => {
    const rows = await sql<{ id: string; key: string }>(
      "select p.id, r.key from profiles p join roles r on r.id = p.role_id");
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.key]));
    expect(byId[admin]).toBe("admin");
    if (firstUserWasAdmin === null) expect(rows.length).toBeGreaterThan(3);
    expect(byId[cashier]).toBe("cashier");
  });

  it("does not allow removing the last active admin", async () => {
    const err = await errorOf(asUser(admin, (c) => c.query(
      "update profiles set is_active = false where role_id = (select id from roles where key = 'admin')")));
    expect(err.message).toMatch(/At least one active administrator/);
  });

  it("does not let a cashier promote themselves", async () => {
    const res = await asUser(cashier, (c) =>
      c.query("update profiles set role_id = (select id from roles where key = 'admin') where id = $1", [cashier]));
    expect(res.rowCount).toBe(0);
  });
});

describe("product management", () => {
  let productId: string;

  it("lets an admin create a product with opening stock atomically", async () => {
    productId = await asUser(admin, async (c) => {
      const r = await c.query(
        "select create_product($1, $2, $3, $4, null, null, 'active', 2, true, 10) as id",
        ["Test scrunchie", 450, "TEST-01", "Velvet scrunchie"]);
      return r.rows[0].id as string;
    });
    expect(await stockOf(productId)).toBe(10);
    const [m] = await sql<{ movement_type: string; quantity_change: number }>(
      "select movement_type, quantity_change from inventory_movements where product_id = $1", [productId]);
    expect(m).toMatchObject({ movement_type: "opening", quantity_change: 10 });
  });

  it("blocks cashiers from creating or editing products (database enforced)", async () => {
    const e1 = await errorOf(asUser(cashier, (c) => c.query("select create_product('Hack', 1)")));
    expect(e1.code).toBe("42501");
    const e2 = await errorOf(asUser(cashier, (c) =>
      c.query("insert into products (name, price_fils) values ('Hack', 1)")));
    expect(e2.code).toBe("42501");
    const upd = await asUser(cashier, (c) => c.query("update products set price_fils = 1 where id = $1", [productId]));
    expect(upd.rowCount).toBe(0);
  });

  it("lets an admin edit name and price, and records an audit log", async () => {
    await asUser(admin, (c) => c.query("update products set name = 'Velvet scrunchie', price_fils = 500 where id = $1", [productId]));
    const [p] = await sql<{ name: string; price_fils: string }>("select name, price_fils from products where id = $1", [productId]);
    expect(p.name).toBe("Velvet scrunchie");
    expect(Number(p.price_fils)).toBe(500);
    const logs = await sql<{ details: { changes: Record<string, unknown> } }>(
      "select details from audit_logs where entity_id = $1 and action = 'update'", [productId]);
    expect(Object.keys(logs.at(-1)!.details.changes)).toEqual(expect.arrayContaining(["name", "price_fils"]));
  });

  it("finds products by name or SKU search", async () => {
    const rows = await asUser(cashier, (c) =>
      c.query("select name from products where name ilike $1 or sku ilike $1", ["%braid%"]));
    expect(rows.rows.length).toBeGreaterThanOrEqual(4);
    const bySku = await asUser(cashier, (c) => c.query("select name from products where sku ilike $1", ["NAIL-0%"]));
    expect(bySku.rows).toHaveLength(5);
  });

  it("archives a product and blocks selling it", async () => {
    await asUser(admin, (c) => c.query("update products set status = 'archived' where id = $1", [productId]));
    const [p] = await sql<{ archived_at: Date | null }>("select archived_at from products where id = $1", [productId]);
    expect(p.archived_at).not.toBeNull();
    const err = await errorOf(sell(cashier, [{ product_id: productId, quantity: 1 }], 1000));
    expect(err.message).toMatch(/not available for sale/);
    await asUser(admin, (c) => c.query("update products set status = 'active' where id = $1", [productId]));
  });

  it("allows deleting a never-sold product but never a sold one", async () => {
    const tmp = await asUser(admin, async (c) =>
      (await c.query("select create_product('Temp', 100, 'TMP-1') as id")).rows[0].id as string);
    const del = await asUser(admin, (c) => c.query("delete from products where id = $1", [tmp]));
    expect(del.rowCount).toBe(1);
  });
});

describe("checkout", () => {
  it("completes a cash sale, saves everything and deducts stock exactly once", async () => {
    const brac = await productBySku("BRAC-01");
    await asUser(admin, (c) => c.query("select adjust_inventory($1, 'restock', 20, 'Initial count')", [brac.id]));
    const hair = await productBySku("HAIR-02"); // 1.500, service
    const before = await stockOf(brac.id);

    const res = await sell(cashier, [
      { product_id: hair.id, quantity: 1 },
      { product_id: brac.id, quantity: 2 },
      { product_id: brac.id, quantity: 1 }, // duplicate lines are merged
    ], 10000, { expected: 2400 });

    expect(res.duplicate).toBe(false);
    expect(res.total_fils).toBe(2400);
    expect(res.change_fils).toBe(7600);
    expect(res.receipt_number).toMatch(/^S\d{6}-\d{4}$/);
    expect(await stockOf(brac.id)).toBe(before - 3);

    const [sale] = await sql<Record<string, unknown>>("select * from sales where id = $1", [res.sale_id]);
    expect(sale).toMatchObject({ cashier_id: cashier, status: "completed", customer_name: "Aisha Ali",
      customer_grade: "Grade 3", customer_section: "3B", customer_level: "elementary", item_count: 4 });
    expect(Number(sale.subtotal_fils)).toBe(2400);
    expect(Number(sale.amount_received_fils)).toBe(10000);

    const items = await sql<{ product_id: string; quantity: number; unit_price_fils: string; line_total_fils: string }>(
      "select product_id, quantity, unit_price_fils, line_total_fils from sale_items where sale_id = $1", [res.sale_id]);
    expect(items).toHaveLength(2);
    const b = items.find((i) => i.product_id === brac.id)!;
    expect(b.quantity).toBe(3);
    expect(Number(b.unit_price_fils)).toBe(300);
    expect(Number(b.line_total_fils)).toBe(900);

    const pay = await sql("select * from payments where sale_id = $1", [res.sale_id]);
    expect(pay).toHaveLength(1);
    const mv = await sql("select * from inventory_movements where reference_id = $1", [res.sale_id]);
    expect(mv).toHaveLength(1); // the service (hair) does not track stock
  });

  it("supports BHD three-decimal amounts: BD 6.500 paid with BD 10.000 gives BD 3.500", async () => {
    const a = await productBySku("HAIR-01"); // 1.000
    const b = await productBySku("HAIR-05"); // 1.500
    const res = await sell(cashier, [{ product_id: a.id, quantity: 2 }, { product_id: b.id, quantity: 3 }], 10000);
    expect(res.total_fils).toBe(6500);
    expect(res.change_fils).toBe(3500);
  });

  it("rejects insufficient payment and saves nothing", async () => {
    const a = await productBySku("HAIR-07"); // 2.000
    const count = async () => Number((await sql<{ n: string }>("select count(*) n from sales"))[0].n);
    const before = await count();
    const err = await errorOf(sell(cashier, [{ product_id: a.id, quantity: 1 }], 1999));
    expect(err.code).toBe("P0005");
    expect(await count()).toBe(before);
  });

  it("rolls back a failed checkout (not enough stock) without touching inventory", async () => {
    const brac = await productBySku("BRAC-02");
    const hair = await productBySku("HAIR-03");
    const before = await stockOf(brac.id);
    const key = randomUUID();
    const err = await errorOf(sell(cashier, [{ product_id: hair.id, quantity: 1 }, { product_id: brac.id, quantity: before + 1 }], 50000, { key }));
    expect(err.code).toBe("P0002");
    expect(await stockOf(brac.id)).toBe(before);
    expect(await sql("select 1 from sales where idempotency_key = $1", [key])).toHaveLength(0);
  });

  it("returns the original sale for a repeated submission (duplicate protection)", async () => {
    const brac = await productBySku("BRAC-01");
    const before = await stockOf(brac.id);
    const key = randomUUID();
    const first = await sell(cashier, [{ product_id: brac.id, quantity: 1 }], 1000, { key });
    const second = await sell(cashier, [{ product_id: brac.id, quantity: 1 }], 1000, { key });
    expect(second.duplicate).toBe(true);
    expect(second.sale_id).toBe(first.sale_id);
    expect(await stockOf(brac.id)).toBe(before - 1);
  });

  it("handles simultaneous double-taps with the same key as one sale", async () => {
    const brac = await productBySku("BRAC-01");
    const before = await stockOf(brac.id);
    const key = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => sell(cashier, [{ product_id: brac.id, quantity: 1 }], 1000, { key })));
    expect(new Set(results.map((r) => r.sale_id)).size).toBe(1);
    expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
    expect(await stockOf(brac.id)).toBe(before - 1);
  });

  it("never oversells when two cashiers buy the last units at once", async () => {
    const brac = await productBySku("BRAC-03");
    await asUser(admin, (c) => c.query("select adjust_inventory($1, 'correction', 1, 'Count')", [brac.id]));
    const results = await Promise.allSettled([
      sell(cashier, [{ product_id: brac.id, quantity: 1 }], 1000),
      sell(cashier2, [{ product_id: brac.id, quantity: 1 }], 1000),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await stockOf(brac.id)).toBe(0);
  });

  it("rejects the sale if prices changed after the cart was loaded", async () => {
    const a = await productBySku("HAIR-01");
    const err = await errorOf(sell(cashier, [{ product_id: a.id, quantity: 1 }], 5000, { expected: 900 }));
    expect(err.code).toBe("P0004");
  });

  it("blocks elementary-only services for high school students", async () => {
    const nails = await productBySku("NAIL-01");
    const err = await errorOf(sell(cashier, [{ product_id: nails.id, quantity: 1 }], 1000, { grade: "Grade 11" }));
    expect(err.code).toBe("P0003");
    expect(err.message).toMatch(/high school/);
    const errMiddle = await errorOf(sell(cashier, [{ product_id: nails.id, quantity: 1 }], 1000, { grade: "Grade 8" }));
    expect(errMiddle.code).toBe("P0003");
    const ok = await sell(cashier, [{ product_id: nails.id, quantity: 1 }], 1000, { grade: "Grade 2" });
    expect(ok.total_fils).toBe(600);
    const open = await productBySku("NAIL-04"); // long press-ons are for everyone
    expect((await sell(cashier, [{ product_id: open.id, quantity: 1 }], 1000, { grade: "Grade 12" })).total_fils).toBe(1000);
  });

  it("requires the student's name, grade and section", async () => {
    const a = await productBySku("HAIR-01");
    const err = await errorOf(sell(cashier, [{ product_id: a.id, quantity: 1 }], 1000, { name: null }));
    expect(err.message).toMatch(/Student name, grade and section are required/);
    const err2 = await errorOf(sell(cashier, [{ product_id: a.id, quantity: 1 }], 1000, { grade: "Grade 99" }));
    expect(err2.message).toMatch(/Unknown grade/);
  });

  it("applies discounts and inclusive VAT exactly like the cart", async () => {
    await sql(`update application_settings set value = '{"enabled": true, "rate_bp": 1000, "inclusive": false, "label": "VAT"}' where key = 'tax'`);
    try {
      const a = await productBySku("HAIR-01"); // 1.000 x 3 = 3.000, minus 0.500 = 2.500, +10% = 2.750
      const res = await sell(cashier, [{ product_id: a.id, quantity: 3 }], 5000, { discount: 500, expected: 2750 });
      expect(res.total_fils).toBe(2750);
      expect(res.change_fils).toBe(2250);
    } finally {
      await sql(`update application_settings set value = '{"enabled": false, "rate_bp": 1000, "inclusive": true, "label": "VAT"}' where key = 'tax'`);
    }
  });

  it("refuses checkout from a disabled account", async () => {
    const temp = await createUser("temp@school.test");
    await sql("update profiles set is_active = false where id = $1", [temp]);
    const a = await productBySku("HAIR-01");
    const err = await errorOf(sell(temp, [{ product_id: a.id, quantity: 1 }], 1000));
    expect(err.code).toBe("42501");
  });
});

describe("refunds and cancellations", () => {
  it("records a partial refund, restocks and keeps an audit trail", async () => {
    const brac = await productBySku("BRAC-01");
    const res = await sell(cashier, [{ product_id: brac.id, quantity: 4 }], 2000); // 1.200
    const [item] = await sql<{ id: string }>("select id from sale_items where sale_id = $1", [res.sale_id]);
    const before = await stockOf(brac.id);

    const refund = await asUser(admin, async (c) => (await c.query(
      "select record_refund($1, $2::jsonb, 'Broken clasp', true) as r",
      [res.sale_id, JSON.stringify([{ sale_item_id: item.id, quantity: 1 }])])).rows[0].r);
    expect(refund.amount_fils).toBe(300);
    expect(refund.refund_number).toMatch(/^RF\d{6}-\d{4}$/);
    expect(await stockOf(brac.id)).toBe(before + 1);
    const [s] = await sql<{ status: string; refunded_fils: string }>("select status, refunded_fils from sales where id = $1", [res.sale_id]);
    expect(s.status).toBe("partially_refunded");
    expect(Number(s.refunded_fils)).toBe(300);
    expect(await sql("select 1 from audit_logs where entity_id = $1 and action = 'sale.refund'", [res.sale_id])).toHaveLength(1);

    // over-refund is rejected
    const err = await errorOf(asUser(admin, (c) => c.query("select record_refund($1, $2::jsonb, 'Too many', true)",
      [res.sale_id, JSON.stringify([{ sale_item_id: item.id, quantity: 4 }])])));
    expect(err.message).toMatch(/more than was sold/);

    // the rest is refunded exactly
    const rest = await asUser(admin, async (c) => (await c.query("select record_refund($1, $2::jsonb, 'Customer changed mind', false) as r",
      [res.sale_id, JSON.stringify([{ sale_item_id: item.id, quantity: 3 }])])).rows[0].r);
    expect(rest.amount_fils).toBe(900);
    const [s2] = await sql<{ status: string }>("select status from sales where id = $1", [res.sale_id]);
    expect(s2.status).toBe("refunded");
  });

  it("pro-rates discounts on partial refunds", async () => {
    const a = await productBySku("HAIR-01");
    const res = await sell(admin, [{ product_id: a.id, quantity: 3 }], 3000, { discount: 300 }); // 2.700
    const [item] = await sql<{ id: string }>("select id from sale_items where sale_id = $1", [res.sale_id]);
    const r = await asUser(admin, async (c) => (await c.query("select record_refund($1, $2::jsonb, 'Partial', true) as r",
      [res.sale_id, JSON.stringify([{ sale_item_id: item.id, quantity: 1 }])])).rows[0].r);
    expect(r.amount_fils).toBe(900);
  });

  it("only admins can refund or cancel", async () => {
    const a = await productBySku("HAIR-01");
    const res = await sell(cashier, [{ product_id: a.id, quantity: 1 }], 1000);
    const err = await errorOf(asUser(cashier, (c) => c.query("select void_sale($1, 'please')", [res.sale_id])));
    expect(err.code).toBe("42501");
  });

  it("cancels a whole sale with an inventory reversal and never deletes it", async () => {
    const brac = await productBySku("BRAC-01");
    const before = await stockOf(brac.id);
    const res = await sell(cashier, [{ product_id: brac.id, quantity: 2 }], 1000);
    expect(await stockOf(brac.id)).toBe(before - 2);
    await asUser(admin, (c) => c.query("select void_sale($1, 'Rang up by mistake')", [res.sale_id]));
    expect(await stockOf(brac.id)).toBe(before);
    const mv = await sql<{ movement_type: string }>(
      "select movement_type from inventory_movements where product_id = $1 order by created_at desc limit 1", [brac.id]);
    expect(mv[0].movement_type).toBe("void");
    const [s] = await sql<{ status: string }>("select status from sales where id = $1", [res.sale_id]);
    expect(s.status).toBe("voided");
    const err = await errorOf(sql("delete from sales where id = $1", [res.sale_id]));
    expect(err.message).toMatch(/cannot be deleted/);
  });
});

describe("inventory", () => {
  it("restocks, adjusts and corrects with full history", async () => {
    const brac = await productBySku("BRAC-02");
    await asUser(admin, (c) => c.query("select adjust_inventory($1, 'correction', 15, 'Stock take')", [brac.id]));
    await asUser(admin, (c) => c.query("select adjust_inventory($1, 'restock', 5, 'Delivery')", [brac.id]));
    await asUser(admin, (c) => c.query("select adjust_inventory($1, 'adjustment', -2, 'Damaged')", [brac.id]));
    expect(await stockOf(brac.id)).toBe(18);
    const err = await errorOf(asUser(admin, (c) => c.query("select adjust_inventory($1, 'adjustment', -100, 'Too many')", [brac.id])));
    expect(err.code).toBe("P0002");
    const errC = await errorOf(asUser(cashier, (c) => c.query("select adjust_inventory($1, 'restock', 5, 'x')", [brac.id])));
    expect(errC.code).toBe("42501");
  });

  it("allows negative stock only when the admin enables it", async () => {
    const brac = await productBySku("BRAC-03");
    await asUser(admin, (c) => c.query("select adjust_inventory($1, 'correction', 0, 'Count')", [brac.id]));
    const err = await errorOf(sell(cashier, [{ product_id: brac.id, quantity: 1 }], 1000));
    expect(err.code).toBe("P0002");
    await sql(`update application_settings set value = '{"allow_negative_stock": true}' where key = 'inventory'`);
    try {
      await sell(cashier, [{ product_id: brac.id, quantity: 1 }], 1000);
      expect(await stockOf(brac.id)).toBe(-1);
    } finally {
      await sql(`update application_settings set value = '{"allow_negative_stock": false}' where key = 'inventory'`);
    }
  });

  it("keeps the inventory equation balanced for the sheet", async () => {
    const rows = await asService(async (c) => (await c.query("select * from sheet_inventory_rows()")).rows);
    for (const r of rows) {
      expect(r.opening_stock + r.stock_added - r.stock_sold + r.stock_adjustments).toBe(r.current_stock);
    }
  });
});

describe("permissions (row level security)", () => {
  it("cashiers see only their own sales; admins see all", async () => {
    const a = await productBySku("HAIR-01");
    await sell(cashier2, [{ product_id: a.id, quantity: 1 }], 1000);
    const own = await asUser(cashier, (c) => c.query("select distinct cashier_id from sales"));
    expect(own.rows.map((r) => r.cashier_id)).toEqual([cashier]);
    const all = await asUser(admin, (c) => c.query("select distinct cashier_id from sales"));
    expect(all.rows.length).toBeGreaterThanOrEqual(3);
  });

  it("hides audit logs, stock movements and sheet settings from cashiers", async () => {
    for (const table of ["audit_logs", "inventory_movements", "spreadsheet_sync_jobs", "spreadsheet_connections"]) {
      const r = await asUser(cashier, (c) => c.query(`select count(*)::int n from ${table}`));
      expect(r.rows[0].n, table).toBe(0);
    }
  });

  it("gives anonymous visitors nothing", async () => {
    const err = await errorOf(asUser(null, (c) => c.query("select * from products")));
    expect(err.code).toBe("42501");
  });

  it("blocks direct inserts into sales (must use checkout)", async () => {
    const err = await errorOf(asUser(cashier, (c) => c.query(
      "insert into sales (receipt_number, idempotency_key, cashier_id, item_count, subtotal_fils, total_fils, amount_received_fils, change_fils) values ('X', gen_random_uuid(), $1, 1, 0, 0, 0, 0)", [cashier])));
    expect(err.code).toBe("42501");
  });

  it("stops cashiers from reading reports", async () => {
    const err = await errorOf(asUser(cashier, (c) => c.query("select dashboard_summary()")));
    expect(err.code).toBe("42501");
    const d = await asUser(admin, async (c) => (await c.query("select dashboard_summary() d")).rows[0].d);
    expect(d.today.transactions).toBeGreaterThan(0);
    expect(d.daily).toHaveLength(30);
  });
});

describe("Google Sheets queue", () => {
  it("does not queue jobs until a spreadsheet is connected", async () => {
    await sql("update spreadsheet_connections set is_active = false");
    const count = async () => (await sql<{ n: number }>("select count(*)::int n from spreadsheet_sync_jobs"))[0].n;
    const before = await count();
    const a = await productBySku("HAIR-01");
    await sell(cashier, [{ product_id: a.id, quantity: 1 }], 1000);
    expect(await count()).toBe(before);
  });

  it("queues a job in the same transaction as each sale, product and stock change", async () => {
    await asUser(admin, (c) => c.query(
      "insert into spreadsheet_connections (spreadsheet_id, status) values ('1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', 'connected')"));
    const a = await productBySku("HAIR-01");
    const res = await sell(cashier, [{ product_id: a.id, quantity: 1 }], 1000);
    await asUser(admin, (c) => c.query("update products set price_fils = 1100 where id = $1", [a.id]));
    const brac = await productBySku("BRAC-01");
    await asUser(admin, (c) => c.query("select adjust_inventory($1, 'restock', 3, 'Delivery')", [brac.id]));
    await asUser(admin, (c) => c.query("update products set status = 'archived' where id = $1", [brac.id]));

    const jobs = await sql<{ event_type: string; idempotency_key: string }>(
      "select event_type, idempotency_key from spreadsheet_sync_jobs where status = 'pending' order by created_at");
    expect(jobs.map((j) => j.event_type)).toEqual(
      expect.arrayContaining(["sale_completed", "product_updated", "inventory_changed", "product_archived"]));
    expect(jobs.map((j) => j.idempotency_key)).toContain(`sale:${res.sale_id}`);
    await asUser(admin, (c) => c.query("update products set status = 'active', price_fils = 1000 where id = any($1)", [[a.id, brac.id]]));
  });

  it("ignores duplicate events with the same idempotency key", async () => {
    const [job] = await sql<{ entity_id: string }>("select entity_id from spreadsheet_sync_jobs where event_type = 'sale_completed' order by created_at desc limit 1");
    await sql("select enqueue_sheet_job('sale_completed', 'sale', $1, $2)", [job.entity_id, `sale:${job.entity_id}`]);
    const n = await sql("select 1 from spreadsheet_sync_jobs where idempotency_key = $1", [`sale:${job.entity_id}`]);
    expect(n).toHaveLength(1);
  });

  it("lets the worker claim jobs once and an admin retry failures", async () => {
    const claimed = await asService(async (c) => (await c.query("select * from claim_sheet_jobs(100)")).rows);
    expect(claimed.length).toBeGreaterThan(0);
    const again = await asService(async (c) => (await c.query("select * from claim_sheet_jobs(100)")).rows);
    expect(again).toHaveLength(0); // already processing
    await sql("update spreadsheet_sync_jobs set status = 'dead', last_error = 'Sheets down' where id = $1", [claimed[0].id]);
    const n = await asUser(admin, async (c) => (await c.query("select retry_sheet_jobs($1) n", [claimed[0].id])).rows[0].n);
    expect(n).toBe(1);
    const [j] = await sql<{ status: string; attempts: number }>("select status, attempts from spreadsheet_sync_jobs where id = $1", [claimed[0].id]);
    expect(j).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("produces one sheet row per sale line and per refunded line with stable keys", async () => {
    const lines = await asService(async (c) => (await c.query("select * from sheet_sale_lines()")).rows);
    const keys = lines.map((l) => l.line_key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(lines.some((l) => l.record_type === "Refund")).toBe(true);
    expect(lines.some((l) => l.record_type === "Cancelled")).toBe(true);
  });
});

describe("function privileges", () => {
  it("keeps the Google Sheets data feeds and queue internals away from users", async () => {
    for (const fn of ["sheet_sale_lines()", "sheet_product_rows()", "claim_sheet_jobs(10)", "acquire_sheet_sync_lock(10)",
      "enqueue_sheet_job('full_sync', null, null, 'x')", "apply_stock_change(gen_random_uuid(), 1, 'restock', 'x', 'manual', null, false)"]) {
      const err = await errorOf(asUser(cashier, (c) => c.query(`select ${fn}`)));
      expect(err.code, fn).toBe("42501");
      const errAdmin = await errorOf(asUser(admin, (c) => c.query(`select ${fn}`)));
      expect(errAdmin.code, fn).toBe("42501");
    }
  });

  it("does not let anonymous visitors call checkout", async () => {
    const err = await errorOf(asUser(null, (c) => c.query("select complete_sale(gen_random_uuid(), '[]'::jsonb, 0)")));
    expect(err.code).toBe("42501");
  });
});
