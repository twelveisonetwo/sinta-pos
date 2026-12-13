"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/errors";
import { googleSheetsApi, serviceAccountEmail } from "@/lib/sheets/google";
import { ensureTabs, runSheetSyncSafely, type SyncSummary } from "@/lib/sheets/worker";
import { rateLimit } from "@/lib/rate-limit";

/** Accepts a full Google Sheets URL or a bare spreadsheet ID. */
function extractId(input: string): string | null {
  const s = input.trim();
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(s);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(s) ? s : null;
}

const done = () => revalidatePath("/settings/google-sheets");

export async function connectSheet(input: string): Promise<ActionResult<{ title: string }>> {
  try {
    await assertAdmin();
    const id = extractId(z.string().max(500).parse(input));
    if (!id) return { ok: false, error: "That doesn't look like a Google Sheets link or ID." };
    const api = googleSheetsApi(id);
    const meta = await api.getSheets(); // proves the service account can open it
    await ensureTabs(api);

    const supabase = await createClient();
    await supabase.from("spreadsheet_connections").update({ is_active: false, status: "disconnected" }).eq("is_active", true);
    const { error } = await supabase.from("spreadsheet_connections").insert({
      spreadsheet_id: id, is_active: true, status: "connected", service_account_email: serviceAccountEmail(),
      last_checked_at: new Date().toISOString(),
    });
    if (error) return fail(error);
    const { error: e2 } = await supabase.rpc("request_full_sheet_sync");
    if (e2) return fail(e2);
    await runSheetSyncSafely();
    done();
    return ok({ title: meta.title });
  } catch (e) {
    return fail(e);
  }
}

export async function testConnection(): Promise<ActionResult<{ title: string }>> {
  try {
    await assertAdmin();
    const supabase = await createClient();
    const { data: conn } = await supabase.from("spreadsheet_connections").select("id, spreadsheet_id").eq("is_active", true).maybeSingle();
    if (!conn) return { ok: false, error: "No spreadsheet is connected." };
    try {
      const meta = await googleSheetsApi(conn.spreadsheet_id).getSheets();
      await supabase.from("spreadsheet_connections").update({ status: "connected", last_error: null, last_checked_at: new Date().toISOString() }).eq("id", conn.id);
      done();
      return ok({ title: meta.title });
    } catch (e) {
      const msg = fail(e).error;
      await supabase.from("spreadsheet_connections").update({ status: "error", last_error: msg, last_checked_at: new Date().toISOString() }).eq("id", conn.id);
      done();
      return { ok: false, error: msg };
    }
  } catch (e) {
    return fail(e);
  }
}

export async function disconnectSheet(): Promise<ActionResult> {
  try {
    await assertAdmin();
    const supabase = await createClient();
    const { error } = await supabase.from("spreadsheet_connections").update({ is_active: false, status: "disconnected" }).eq("is_active", true);
    if (error) return fail(error);
    done();
    return ok(undefined);
  } catch (e) {
    return fail(e);
  }
}

export async function syncNow(full: boolean): Promise<ActionResult<SyncSummary>> {
  try {
    const me = await assertAdmin();
    if (!rateLimit(`sync:${me.id}`, 6, 60_000)) return { ok: false, error: "Please wait a moment before syncing again." };
    const supabase = await createClient();
    if (full) {
      const { error } = await supabase.rpc("request_full_sheet_sync");
      if (error) return fail(error);
    }
    const summary = await runSheetSyncSafely();
    done();
    if (summary.status === "failed") return { ok: false, error: summary.error ?? "Sync failed" };
    return ok(summary);
  } catch (e) {
    return fail(e);
  }
}

export async function retryFailed(jobId: string | null): Promise<ActionResult<{ count: number }>> {
  try {
    await assertAdmin();
    if (jobId) z.string().uuid().parse(jobId);
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("retry_sheet_jobs", { p_job_id: jobId });
    if (error) return fail(error);
    await runSheetSyncSafely();
    done();
    return ok({ count: Number(data) });
  } catch (e) {
    return fail(e);
  }
}
