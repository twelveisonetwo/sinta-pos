import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { googleCredentials, cronSecret } from "@/lib/env";
import { PageHeader } from "@/components/app/page-header";
import { SETTINGS_TABS } from "../tabs";
import { SheetsDashboard } from "./sheets-dashboard";

export const metadata = { title: "Google Sheets" };

export default async function GoogleSheetsPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: conn }, { data: jobs }, { data: logs }, counts] = await Promise.all([
    supabase.from("spreadsheet_connections").select("*").eq("is_active", true).maybeSingle(),
    supabase.from("spreadsheet_sync_jobs").select("id, event_type, status, attempts, max_attempts, last_error, next_attempt_at, created_at, completed_at")
      .in("status", ["pending", "processing", "failed", "dead"]).order("created_at", { ascending: false }).limit(50),
    supabase.from("spreadsheet_sync_logs").select("id, level, message, created_at").order("created_at", { ascending: false }).limit(30),
    Promise.all(["pending", "failed", "dead", "succeeded"].map(async (s) => {
      const { count } = await supabase.from("spreadsheet_sync_jobs").select("id", { count: "exact", head: true }).eq("status", s);
      return [s, count ?? 0] as const;
    })),
  ]);
  const creds = googleCredentials();
  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader title="Settings" description="Every sale, refund and stock change is copied to your Google Sheet automatically." tabs={SETTINGS_TABS} activeTab="/settings/google-sheets" />
      <SheetsDashboard
        connection={conn}
        jobs={jobs ?? []}
        logs={logs ?? []}
        counts={Object.fromEntries(counts)}
        serviceAccount={creds?.email ?? null}
        hasCredentials={!!creds}
        hasServiceKey={!!(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)}
        hasCron={!!cronSecret()}
      />
    </main>
  );
}
