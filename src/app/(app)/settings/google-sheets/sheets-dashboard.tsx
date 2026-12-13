"use client";
import { useState, useTransition } from "react";
import { CheckCircle2, ExternalLink, Loader2, PlugZap, RefreshCw, RotateCcw, Unplug, XCircle, AlertTriangle, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { formatDateTime } from "@/lib/format";
import { connectSheet, disconnectSheet, retryFailed, syncNow, testConnection } from "./actions";

interface Conn { id: string; spreadsheet_id: string; status: string; last_checked_at: string | null; last_successful_sync_at: string | null; last_full_sync_at: string | null; last_error: string | null; service_account_email: string | null }
interface Job { id: string; event_type: string; status: string; attempts: number; max_attempts: number; last_error: string | null; next_attempt_at: string; created_at: string }
interface Log { id: string; level: string; message: string; created_at: string }

const EVENT: Record<string, string> = {
  product_created: "Product added", product_updated: "Product changed", product_archived: "Product archived",
  sale_completed: "Sale", inventory_changed: "Stock change", refund_recorded: "Refund / cancel", full_sync: "Full sync",
};

export function SheetsDashboard(props: {
  connection: Conn | null; jobs: Job[]; logs: Log[]; counts: Record<string, number>;
  serviceAccount: string | null; hasCredentials: boolean; hasServiceKey: boolean; hasCron: boolean;
}) {
  const { connection: c } = props;
  const [link, setLink] = useState("");
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string; data?: unknown }>, success: (d: unknown) => string) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) toast.success(success(r.data)); else toast.error((r as { error: string }).error, { duration: 10000 });
    });

  const ready = props.hasCredentials && props.hasServiceKey;

  return (
    <div className="space-y-6">
      {!ready && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="flex gap-3 text-sm">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-medium">Server setup needed before connecting</p>
              <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                {!props.hasCredentials && <li>GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY are not set.</li>}
                {!props.hasServiceKey && <li>SUPABASE_SECRET_KEY is not set (the background sync needs it).</li>}
              </ul>
              <p className="mt-1 text-muted-foreground">Follow the steps at the bottom of this page, add the values in Vercel, then redeploy. Sales are still saved and queued in the meantime.</p>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">Connection
              {c ? (c.status === "connected" ? <Badge className="bg-emerald-600 text-white"><CheckCircle2 /> Connected</Badge> : c.status === "error" ? <Badge variant="destructive"><XCircle /> Error</Badge> : <Badge variant="secondary">{c.status}</Badge>) : <Badge variant="secondary">Not connected</Badge>}
            </CardTitle>
            <CardDescription>Supabase is the source of truth. The sheet is a read-only mirror for reporting; edits made in the sheet are overwritten.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {c ? (
              <>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="text-xs text-muted-foreground">Last successful sync</dt><dd>{c.last_successful_sync_at ? formatDateTime(c.last_successful_sync_at) : "Never"}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Last full sync</dt><dd>{c.last_full_sync_at ? formatDateTime(c.last_full_sync_at) : "Never"}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Last checked</dt><dd>{c.last_checked_at ? formatDateTime(c.last_checked_at) : "—"}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Waiting / failed</dt><dd>{props.counts.pending ?? 0} waiting · {(props.counts.failed ?? 0) + (props.counts.dead ?? 0)} failed</dd></div>
                </dl>
                {c.last_error && <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{c.last_error}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline"><a href={`https://docs.google.com/spreadsheets/d/${c.spreadsheet_id}`} target="_blank" rel="noopener"><ExternalLink /> Open sheet</a></Button>
                  <Button onClick={() => run(() => syncNow(false), (d) => `Synced ${(d as { processed: number }).processed} change(s)`)} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync now</Button>
                  <Button variant="outline" onClick={() => run(() => syncNow(true), () => "Full sync done: every tab rebuilt from the database")} disabled={pending}>Full re-sync</Button>
                  <Button variant="outline" onClick={() => run(testConnection, (d) => `Connected to "${(d as { title: string }).title}"`)} disabled={pending}><PlugZap /> Test</Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild><Button variant="ghost" className="text-destructive hover:text-destructive"><Unplug /> Disconnect</Button></AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader><AlertDialogTitle>Disconnect Google Sheets?</AlertDialogTitle>
                        <AlertDialogDescription>The sheet keeps what it has, but new sales won&apos;t be copied. Reconnecting runs a full re-sync so nothing is missed.</AlertDialogDescription></AlertDialogHeader>
                      <AlertDialogFooter><AlertDialogCancel>Keep</AlertDialogCancel><AlertDialogAction onClick={() => run(disconnectSheet, () => "Disconnected")}>Disconnect</AlertDialogAction></AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </>
            ) : null}
            <div className="space-y-2 border-t pt-4">
              <Label htmlFor="sheet">{c ? "Switch to another spreadsheet" : "Spreadsheet link or ID"}</Label>
              <div className="flex gap-2">
                <Input id="sheet" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
                <Button disabled={!link || pending || !ready} onClick={() => run(() => connectSheet(link), (d) => `Connected to "${(d as { title: string }).title}". All tabs are being filled.`)}>
                  {pending && <Loader2 className="animate-spin" />} Connect
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-start justify-between">
            <div><CardTitle>Sync queue</CardTitle><CardDescription>Changes waiting or failed. Failed jobs retry automatically with increasing delays.</CardDescription></div>
            {((props.counts.failed ?? 0) + (props.counts.dead ?? 0)) > 0 && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => retryFailed(null), (d) => `Retried ${(d as { count: number }).count} job(s)`)}><RotateCcw /> Retry all failed</Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow className="bg-muted/50"><TableHead className="pl-6">Change</TableHead><TableHead>Status</TableHead><TableHead>Tries</TableHead><TableHead className="pr-6" /></TableRow></TableHeader>
              <TableBody>
                {props.jobs.length === 0 && <TableRow><TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">All caught up. {props.counts.succeeded ?? 0} changes synced so far.</TableCell></TableRow>}
                {props.jobs.map((j) => (
                  <TableRow key={j.id}>
                    <TableCell className="pl-6"><p className="text-sm">{EVENT[j.event_type] ?? j.event_type}</p><p className="text-xs text-muted-foreground">{formatDateTime(j.created_at)}</p>
                      {j.last_error && <p className="max-w-72 truncate text-xs text-destructive" title={j.last_error}>{j.last_error}</p>}</TableCell>
                    <TableCell><Badge variant={j.status === "dead" || j.status === "failed" ? "destructive" : "secondary"}>{j.status === "dead" ? "gave up" : j.status}</Badge></TableCell>
                    <TableCell className="tabular text-sm">{j.attempts}/{j.max_attempts}</TableCell>
                    <TableCell className="pr-6 text-right">{(j.status === "failed" || j.status === "dead") && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => retryFailed(j.id), () => "Retried")}>Retry</Button>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Sync log</CardTitle></CardHeader>
        <CardContent>
          {props.logs.length === 0 ? <p className="text-sm text-muted-foreground">Nothing logged yet.</p> : (
            <ul className="space-y-1.5 text-sm">
              {props.logs.map((l) => (
                <li key={l.id} className="flex gap-3">
                  <span className="w-36 shrink-0 text-xs text-muted-foreground">{formatDateTime(l.created_at)}</span>
                  <span className={l.level === "error" ? "text-destructive" : l.level === "warn" ? "text-amber-600" : ""}>{l.message}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <SetupGuide serviceAccount={props.serviceAccount} hasCron={props.hasCron} />
    </div>
  );
}

function SetupGuide({ serviceAccount, hasCron }: { serviceAccount: string | null; hasCron: boolean }) {
  return (
    <Card>
      <CardHeader><CardTitle>How to set up Google Sheets (one time, about 10 minutes)</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm leading-relaxed">
        <ol className="list-decimal space-y-3 pl-5">
          <li>Go to <a className="text-primary underline" href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">Google Cloud Console</a> and create a project (any name, e.g. &quot;school-pos&quot;).</li>
          <li>Open <a className="text-primary underline" href="https://console.cloud.google.com/apis/library/sheets.googleapis.com" target="_blank" rel="noopener">Google Sheets API</a> and click <strong>Enable</strong>.</li>
          <li>Go to <a className="text-primary underline" href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noopener">IAM &amp; Admin → Service accounts</a> → <strong>Create service account</strong>. No roles are needed. Click Done.</li>
          <li>Open the service account → <strong>Keys</strong> → <strong>Add key → Create new key → JSON</strong>. A file downloads. Keep it private; never put it in the code or send it in chat.</li>
          <li>In <strong>Vercel → your project → Settings → Environment Variables</strong> add:
            <ul className="mt-1 list-disc pl-5">
              <li><code>GOOGLE_SERVICE_ACCOUNT_EMAIL</code> = the <code>client_email</code> from the JSON file</li>
              <li><code>GOOGLE_PRIVATE_KEY</code> = the <code>private_key</code> from the JSON file (the whole value including <code>-----BEGIN PRIVATE KEY-----</code>)</li>
            </ul>
            Then redeploy.</li>
          <li>Create a new Google Sheet. Click <strong>Share</strong>, paste the service account email{serviceAccount && <> (<code className="break-all">{serviceAccount}</code> <button className="inline-flex align-middle" onClick={() => { navigator.clipboard.writeText(serviceAccount); toast.success("Copied"); }} aria-label="Copy email"><Copy className="size-3.5" /></button>)</>}, choose <strong>Editor</strong>, untick &quot;Notify&quot;, and share.</li>
          <li>Copy the sheet&apos;s link, paste it above and press <strong>Connect</strong>. The app creates the five tabs (Product Catalogue, Sales Transactions, Inventory, Daily Sales, Monthly Reports) and fills them.</li>
        </ol>
        <div className="rounded-lg bg-muted/60 p-3">
          <p className="font-medium">How updates happen</p>
          <p className="text-muted-foreground">Each sale is saved in the database first. Right after, the app copies it to the sheet within seconds. If Google is down, the change waits in the queue and is retried automatically{hasCron ? " (a background job also checks the queue regularly)" : ""}. Every row has a unique ID in the last column, so retries never create duplicates.</p>
          {!hasCron && <p className="mt-1 text-amber-700 dark:text-amber-300">Tip: set CRON_SECRET in Vercel so the background retry job runs (see README).</p>}
        </div>
      </CardContent>
    </Card>
  );
}
