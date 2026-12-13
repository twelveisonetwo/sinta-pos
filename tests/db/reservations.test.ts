import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { asUser, createUser, errorOf, productBySku, sql } from "./helpers";

let cashier: string;
let disabled: string;

beforeAll(async () => {
  await createUser(`res-admin-${randomUUID()}@school.test`, "admin");
  cashier = await createUser(`res-cashier-${randomUUID()}@school.test`);
  disabled = await createUser(`res-off-${randomUUID()}@school.test`);
  await sql("update profiles set is_active = false where id = $1", [disabled]);
});

async function reserve(userId: string, sku: string, grade: string | null, holdMinutes = 30) {
  const p = await productBySku(sku);
  return asUser(userId, async (c) => {
    const r = await c.query(
      "select create_reservation($1, $2, $3, $4, now() + interval '1 day', $5) as id",
      [p.id, "Mariam", grade, "4A", holdMinutes],
    );
    return r.rows[0].id as string;
  });
}

async function view(id: string) {
  const [r] = await sql<{ status: string; effective_status: string; code: string; price_fils: string; sale_id: string | null }>(
    "select status, effective_status, code, price_fils, sale_id from reservations_view where id = $1", [id]);
  return r;
}

async function payFor(userId: string, sku: string) {
  const p = await productBySku(sku);
  return asUser(userId, async (c) => {
    const r = await c.query("select complete_sale($1, $2::jsonb, $3, 0, null, 'Mariam', 'Grade 4', '4A') as r",
      [randomUUID(), JSON.stringify([{ product_id: p.id, quantity: 1 }]), p.price]);
    return r.rows[0].r.sale_id as string;
  });
}

describe("reservations", () => {
  it("creates a booking with a code, price and hold time", async () => {
    const id = await reserve(cashier, "HAIR-02", "Grade 4");
    const r = await view(id);
    expect(r.code).toMatch(/^R\d{6}-\d{3}$/);
    expect(Number(r.price_fils)).toBe((await productBySku("HAIR-02")).price);
    expect(r.effective_status).toBe("reserved");
  });

  it("blocks elementary-only services for high-school students", async () => {
    const e = await errorOf(reserve(cashier, "NAIL-01", "Grade 11"));
    expect(e.code).toBe("P0003");
  });

  it("shows unpaid bookings past their hold time as expired", async () => {
    const id = await reserve(cashier, "HAIR-01", null);
    await sql("update reservations set hold_until = now() - interval '1 minute' where id = $1", [id]);
    expect((await view(id)).effective_status).toBe("expired");
    await asUser(cashier, (c) => c.query("select update_reservation($1, 'extend', null, 30)", [id]));
    expect((await view(id)).effective_status).toBe("reserved");
  });

  it("is paid through checkout, then done; idempotent and checked", async () => {
    const id = await reserve(cashier, "HAIR-03", "Grade 4");
    const e1 = await errorOf(asUser(cashier, (c) => c.query("select update_reservation($1, 'done')", [id])));
    expect(e1.message).toMatch(/payment first/);

    const otherSale = await payFor(cashier, "HAIR-01");
    const e2 = await errorOf(asUser(cashier, (c) => c.query("select mark_reservation_paid($1, $2)", [id, otherSale])));
    expect(e2.message).toMatch(/does not include/);

    const sale = await payFor(cashier, "HAIR-03");
    await asUser(cashier, (c) => c.query("select mark_reservation_paid($1, $2)", [id, sale]));
    await asUser(cashier, (c) => c.query("select mark_reservation_paid($1, $2)", [id, sale])); // retry is harmless
    expect((await view(id)).status).toBe("paid");
    const e3 = await errorOf(asUser(cashier, (c) => c.query("select update_reservation($1, 'cancel', 'x')", [id])));
    expect(e3.message).toMatch(/refund/);
    await asUser(cashier, (c) => c.query("select update_reservation($1, 'done')", [id]));
    expect((await view(id)).status).toBe("done");
  });

  it("can be cancelled with a reason", async () => {
    const id = await reserve(cashier, "HAIR-04", null);
    await asUser(cashier, (c) => c.query("select update_reservation($1, 'cancel', 'Student absent')", [id]));
    const [r] = await sql<{ status: string; cancel_reason: string }>("select status, cancel_reason from reservations where id = $1", [id]);
    expect(r).toEqual({ status: "cancelled", cancel_reason: "Student absent" });
  });

  it("cannot be written directly or by disabled / anonymous users", async () => {
    const p = await productBySku("HAIR-01");
    const direct = await errorOf(asUser(cashier, (c) => c.query(
      "insert into reservations (code, product_id, price_fils, customer_name, hold_until) values ('X', $1, 0, 'x', now())", [p.id])));
    expect(direct.code).toBe("42501");
    expect((await errorOf(reserve(disabled, "HAIR-01", null))).code).toBe("42501");
    const anon = await errorOf(asUser(null, (c) => c.query("select create_reservation(gen_random_uuid(), 'x', null, null, null, 30)")));
    expect(anon.code).toBe("42501");
  });
});
