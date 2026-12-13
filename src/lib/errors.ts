import { AuthError } from "@/lib/auth";
import { ZodError } from "zod";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

interface PgLikeError {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

/** Turns database / validation errors into a message a cashier can act on. */
export function friendlyError(e: unknown): string {
  if (e instanceof AuthError) return e.message;
  if (e instanceof ZodError) return e.issues.map((i) => i.message).join(". ");
  const err = e as PgLikeError;
  const msg = err?.message ?? String(e);
  switch (err?.code) {
    case "23505":
      if (/sku/i.test(msg)) return "Another product already uses that SKU.";
      if (/categories_name/i.test(msg)) return "A category with that name already exists.";
      return "That value is already in use.";
    case "23503":
      if (/sale_items|inventory_movements/.test(msg))
        return "This product has sales or stock history, so it can't be deleted. Archive it instead.";
      return "This record is still in use elsewhere.";
    case "23514":
      return "Some values are out of range. Please check the form.";
    case "42501":
      return /row-level security/i.test(msg) ? "You don't have permission to do that." : msg;
    case "PGRST301":
    case "PGRST303":
      return "Your session has expired. Please sign in again.";
  }
  if (/fetch failed|network/i.test(msg)) return "Can't reach the server. Check the internet connection and try again.";
  return msg;
}

export function ok<T>(data: T): ActionResult<T> {
  return { ok: true, data };
}

export function fail(e: unknown): { ok: false; error: string } {
  if (!(e instanceof AuthError) && !(e instanceof ZodError)) console.error("[action] failed", e);
  return { ok: false, error: friendlyError(e) };
}
