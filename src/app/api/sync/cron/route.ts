import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { cronSecret } from "@/lib/env";
import { runSheetSyncSafely } from "@/lib/sheets/worker";

export const maxDuration = 60;

function authorized(req: NextRequest): boolean {
  const secret = cronSecret();
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Background queue runner. Called by Vercel Cron and (optionally) by Supabase
 * pg_cron every minute. Requires Authorization: Bearer <CRON_SECRET>.
 */
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const summary = await runSheetSyncSafely();
  return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
}

export const POST = GET;
