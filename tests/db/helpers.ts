import { Pool, type PoolClient } from "pg";
import { randomUUID } from "node:crypto";

// Uses a local PostgreSQL with supabase/tests/supabase_shim.sql + all migrations.
// Run `npm run test:db` (resets the DB first). Override with TEST_DATABASE_URL.
export const pool = new Pool({
  connectionString: process.env.TEST_DATABASE_URL ?? "postgresql://root@localhost/pos_test?host=/var/run/postgresql",
  max: 10,
});

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool.query(text, params);
  return res.rows as T[];
}

/** Run fn inside a transaction as an authenticated Supabase user (RLS applies). */
export async function asUser<T>(userId: string | null, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${userId ? "authenticated" : "anon"}`);
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Run fn as the service role (bypasses RLS, like the server-side sync worker). */
export async function asService<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role service_role");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function createUser(email: string, role?: "admin" | "cashier"): Promise<string> {
  const id = randomUUID();
  await sql(
    "insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3, $4)",
    [id, email, { full_name: email.split("@")[0] }, role ? { role } : {}],
  );
  return id;
}

export async function stockOf(productId: string): Promise<number> {
  const [r] = await sql<{ quantity: number }>("select quantity from inventory_levels where product_id = $1", [productId]);
  return r.quantity;
}

export async function productBySku(sku: string) {
  const [r] = await sql<{ id: string; price_fils: string }>("select id, price_fils from products where sku = $1", [sku]);
  return { id: r.id, price: Number(r.price_fils) };
}

export async function errorOf(p: Promise<unknown>): Promise<{ code?: string; message: string }> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message: string };
    return { code: err.code, message: err.message };
  }
  throw new Error("Expected the operation to fail, but it succeeded");
}
