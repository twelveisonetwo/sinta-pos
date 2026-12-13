import { Banknote, Hash, Package, Undo2 } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { SalesChart, type Bucket } from "@/components/app/sales-chart";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatBHD } from "@/lib/money";
import { localDateString } from "@/lib/format";
import { SALES_TABS } from "../tabs";

export const metadata = { title: "Sales reports" };

interface Report {
  summary: { gross_fils: number; refunds_fils: number; net_fils: number; discount_fils: number; tax_fils: number; transactions: number; items_sold: number; average_fils: number };
  by_day: Bucket[];
  by_product: { product_id: string; name: string; category: string | null; qty: number; revenue: number }[];
  by_category: { name: string; qty: number; revenue: number }[];
  by_cashier: { name: string; transactions: number; total: number }[];
  by_level: { name: string; transactions: number; total: number }[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LEVEL: Record<string, string> = { elementary: "Elementary", middle: "Middle school", high: "High school", unspecified: "Not given" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const today = localDateString();
  const from = sp.from && DATE.test(sp.from) ? sp.from : `${today.slice(0, 8)}01`;
  const to = sp.to && DATE.test(sp.to) ? sp.to : today;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sales_report", { p_from: from, p_to: to });
  const r = data as Report | null;

  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader title="Sales" description="Totals for any date range, from the actual transaction records." tabs={SALES_TABS} activeTab="/sales/reports" />
      <form className="mb-6 flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">From<Input type="date" name="from" defaultValue={from} className="h-10" /></label>
        <label className="text-xs text-muted-foreground">To<Input type="date" name="to" defaultValue={to} className="h-10" /></label>
        <Button type="submit" className="h-10">Show</Button>
        <Button variant="outline" className="h-10" asChild><a href={`/api/export/sales?from=${from}&to=${to}`}>Export these sales (CSV)</a></Button>
      </form>
      {error && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error.message}</p>}
      {r && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Net sales" value={formatBHD(Number(r.summary.net_fils))} hint={`Gross ${formatBHD(Number(r.summary.gross_fils))}`} icon={Banknote} />
            <StatCard label="Transactions" value={String(r.summary.transactions)} hint={`Average ${formatBHD(Number(r.summary.average_fils))}`} icon={Hash} tone="pink" />
            <StatCard label="Items sold" value={String(r.summary.items_sold)} icon={Package} tone="violet" />
            <StatCard label="Refunds" value={formatBHD(Number(r.summary.refunds_fils))} hint={`Discounts ${formatBHD(Number(r.summary.discount_fils))} · Tax ${formatBHD(Number(r.summary.tax_fils))}`} icon={Undo2} tone="amber" />
          </div>
          <Card>
            <CardHeader><CardTitle className="text-base">Daily sales</CardTitle></CardHeader>
            <CardContent><SalesChart series={{ daily: r.by_day }} /></CardContent>
          </Card>
          <div className="grid gap-6 xl:grid-cols-2">
            <BreakdownCard title="By product" rows={r.by_product.map((p) => ({ name: p.name, sub: p.category ?? "", count: `${p.qty} sold`, value: Number(p.revenue) }))} />
            <BreakdownCard title="By category" rows={r.by_category.map((c) => ({ name: c.name, sub: "", count: `${c.qty} sold`, value: Number(c.revenue) }))} />
            <BreakdownCard title="By school level" rows={r.by_level.map((c) => ({ name: LEVEL[c.name] ?? c.name, sub: "", count: `${c.transactions} sales`, value: Number(c.total) }))} />
            <BreakdownCard title="By cashier" rows={r.by_cashier.map((c) => ({ name: c.name, sub: "", count: `${c.transactions} sales`, value: Number(c.total) }))} />
          </div>
        </div>
      )}
    </main>
  );
}

function BreakdownCard({ title, rows }: { title: string; rows: { name: string; sub: string; count: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">No data for this range.</p> : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.name + r.sub} className="space-y-1">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="truncate">{r.name}{r.sub && <span className="ml-1 text-xs text-muted-foreground">{r.sub}</span>}</span>
                  <span className="tabular shrink-0"><span className="mr-2 text-muted-foreground">{r.count}</span>{formatBHD(r.value)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary" style={{ width: `${(r.value / max) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
