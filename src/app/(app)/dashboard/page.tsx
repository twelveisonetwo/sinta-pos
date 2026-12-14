import Link from "next/link";
import { AlertTriangle, Banknote, Landmark, CalendarDays, CalendarRange, Package, Receipt, ShoppingBag, TrendingUp } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { SalesChart, type Bucket } from "@/components/app/sales-chart";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatBHD } from "@/lib/money";
import { formatTime, formatDate } from "@/lib/format";
import { SALE_STATUS_LABELS, type SaleStatus } from "@/lib/types";

export const metadata = { title: "Dashboard" };

interface Period { gross_fils: number; refunds_fils: number; net_fils: number; transactions: number; items_sold: number; average_fils: number }
interface Summary {
  today: Period; week: Period; month: Period; all_time?: Period;
  best_sellers: { product_id: string; name: string; qty: number; revenue: number }[];
  low_stock: { id: string; name: string; sku: string | null; quantity: number; min_stock: number }[];
  recent: { id: string; receipt_number: string; created_at: string; total_fils: number; status: SaleStatus; item_count: number; customer_name: string | null; customer_grade: string | null; cashier: string | null }[];
  daily: Bucket[]; weekly: Bucket[]; monthly: Bucket[];
}

export default async function DashboardPage() {
  const user = await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dashboard_summary");
  if (error) throw new Error(error.message);
  const s = data as Summary;

  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader
        title={`Hello, ${user.fullName.split(" ")[0]}`}
        description={`Here's how the stall is doing. ${formatDate(new Date())}`}
        actions={<Button asChild size="lg"><Link href="/pos"><ShoppingBag /> Open cashier</Link></Button>}
      />

      {s.all_time && (
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4 rounded-lg border border-gold/50 bg-card p-5">
          <div className="flex items-center gap-3">
            <Landmark className="size-6 text-gold" />
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.25em] text-muted-foreground">Total collected, all time</p>
              <p className="tabular text-4xl font-semibold tracking-tight text-primary">{formatBHD(Number(s.all_time.net_fils))}</p>
            </div>
          </div>
          <p className="tabular text-sm text-muted-foreground">
            {s.all_time.transactions} sales · {s.all_time.items_sold} items
            {Number(s.all_time.refunds_fils) > 0 && <> · {formatBHD(Number(s.all_time.refunds_fils))} refunded</>}
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Sales today" value={formatBHD(Number(s.today.net_fils))} hint={`${s.today.transactions} transactions`} icon={Banknote} />
        <StatCard label="This week" value={formatBHD(Number(s.week.net_fils))} hint={`${s.week.transactions} transactions`} icon={CalendarDays} tone="pink" />
        <StatCard label="This month" value={formatBHD(Number(s.month.net_fils))} hint={`${s.month.transactions} transactions`} icon={CalendarRange} tone="violet" />
        <StatCard label="Average sale (month)" value={formatBHD(Number(s.month.average_fils))} hint={`${s.month.items_sold} items sold this month · ${s.today.items_sold} today`} icon={TrendingUp} tone="amber" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader><CardTitle className="text-base">Sales</CardTitle></CardHeader>
          <CardContent><SalesChart series={{ daily: s.daily, weekly: s.weekly, monthly: s.monthly }} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Best sellers this month</CardTitle></CardHeader>
          <CardContent>
            {s.best_sellers.length === 0 ? <p className="text-sm text-muted-foreground">No sales yet this month.</p> : (
              <ol className="space-y-3">
                {s.best_sellers.map((b, i) => {
                  const max = s.best_sellers[0].qty || 1;
                  return (
                    <li key={b.product_id} className="space-y-1">
                      <div className="flex justify-between gap-2 text-sm">
                        <span className="truncate"><span className="mr-2 text-muted-foreground">{i + 1}.</span>{b.name}</span>
                        <span className="tabular shrink-0 text-muted-foreground">{b.qty} · {formatBHD(Number(b.revenue))}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary" style={{ width: `${(b.qty / max) * 100}%` }} /></div>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base"><Receipt className="size-4" /> Recent transactions</CardTitle>
            <Button variant="ghost" size="sm" asChild><Link href="/sales">View all</Link></Button>
          </CardHeader>
          <CardContent>
            {s.recent.length === 0 ? <p className="text-sm text-muted-foreground">No sales yet.</p> : (
              <ul className="divide-y">
                {s.recent.map((r) => (
                  <li key={r.id}>
                    <Link href={`/sales/${r.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-muted/40">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{r.receipt_number} <span className="font-normal text-muted-foreground">· {r.customer_name ?? "—"}{r.customer_grade ? `, ${r.customer_grade}` : ""}</span></p>
                        <p className="text-xs text-muted-foreground">{formatTime(r.created_at)} · {r.item_count} items · {r.cashier ?? ""}{r.status !== "completed" ? ` · ${SALE_STATUS_LABELS[r.status]}` : ""}</p>
                      </div>
                      <span className="tabular text-sm font-semibold">{formatBHD(Number(r.total_fils))}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="size-4 text-amber-500" /> Low stock</CardTitle>
            <Button variant="ghost" size="sm" asChild><Link href="/products/inventory">Manage</Link></Button>
          </CardHeader>
          <CardContent>
            {s.low_stock.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Package className="size-4" /> Everything is stocked.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {s.low_stock.map((p) => (
                  <li key={p.id} className="flex justify-between gap-2">
                    <span className="truncate">{p.name}</span>
                    <span className={p.quantity <= 0 ? "font-semibold text-destructive" : "font-semibold text-amber-600"}>{p.quantity} left</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
