import Link from "next/link";
import { Download, ReceiptText } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBHD } from "@/lib/money";
import { formatDate, formatTime } from "@/lib/format";
import { SALE_STATUS_LABELS, type SaleStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { readFilters, salesQuery } from "./query";
import { SALES_TABS, STATUS_STYLE } from "./tabs";
import { SalesFiltersBar } from "./filters";

export const metadata = { title: "Sales" };
const PAGE_SIZE = 50;



interface SaleListRow {
  id: string; receipt_number: string; created_at: string; status: SaleStatus; item_count: number; total_fils: number;
  amount_received_fils: number; change_fils: number; refunded_fils: number; customer_name: string | null;
  customer_grade: string | null; customer_section: string | null; profiles: { full_name: string } | null;
}

export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const filters = readFilters(sp);
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = await createClient();
  const { data, count, error } = await salesQuery(
    supabase, filters,
    "id, receipt_number, created_at, status, item_count, total_fils, amount_received_fils, change_fils, refunded_fils, customer_name, customer_grade, customer_section, profiles!sales_cashier_id_fkey(full_name)",
    true,
  ).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as SaleListRow[];
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]);
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));

  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader
        title="Sales"
        description={user.role === "admin" ? "Every transaction, receipt, refund and cancellation." : "Your transactions."}
        tabs={user.role === "admin" ? SALES_TABS : undefined}
        activeTab="/sales"
        actions={user.role === "admin" ? <Button variant="outline" asChild><a href={`/api/export/sales?${qs}`}><Download /> Export CSV</a></Button> : undefined}
      />
      <SalesFiltersBar filters={filters} />
      <Card className="mt-4 overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="pl-4">Receipt</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Student</TableHead>
              <TableHead>Cashier</TableHead>
              <TableHead className="text-right">Items</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Cash in</TableHead>
              <TableHead className="text-right">Change</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-4 text-right">Receipt</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={10} className="py-12 text-center text-muted-foreground">No sales found.</TableCell></TableRow>}
            {rows.map((s) => (
              <TableRow key={s.id} className="relative">
                <TableCell className="pl-4 font-medium">
                  <Link href={`/sales/${s.id}`} className="after:absolute after:inset-0 hover:underline">{s.receipt_number}</Link>
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm"><span>{formatDate(s.created_at)}</span> <span className="text-muted-foreground">{formatTime(s.created_at)}</span></TableCell>
                <TableCell className="text-sm">
                  {s.customer_name ?? "—"}
                  {s.customer_grade && <span className="block text-xs text-muted-foreground">{s.customer_grade} · {s.customer_section}</span>}
                </TableCell>
                <TableCell className="text-sm">{s.profiles?.full_name ?? "—"}</TableCell>
                <TableCell className="tabular text-right">{s.item_count}</TableCell>
                <TableCell className="tabular text-right font-semibold">{formatBHD(Number(s.total_fils))}</TableCell>
                <TableCell className="tabular text-right text-muted-foreground">{formatBHD(Number(s.amount_received_fils))}</TableCell>
                <TableCell className="tabular text-right text-muted-foreground">{formatBHD(Number(s.change_fils))}</TableCell>
                <TableCell><span className={cn("whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium", STATUS_STYLE[s.status])}>{SALE_STATUS_LABELS[s.status]}</span></TableCell>
                <TableCell className="pr-4 text-right">
                  <Button variant="outline" size="sm" asChild className="relative z-10">
                    <Link href={`/sales/${s.id}`}><ReceiptText /> View receipt</Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Page {page} of {pages} · {count} sales</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild disabled={page <= 1}>
              <Link aria-disabled={page <= 1} className={cn(page <= 1 && "pointer-events-none opacity-50")} href={`/sales?${new URLSearchParams({ ...Object.fromEntries(qs), page: String(page - 1) })}`}>Previous</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link aria-disabled={page >= pages} className={cn(page >= pages && "pointer-events-none opacity-50")} href={`/sales?${new URLSearchParams({ ...Object.fromEntries(qs), page: String(page + 1) })}`}>Next</Link>
            </Button>
          </div>
        </div>
      )}
    </main>
  );
}
