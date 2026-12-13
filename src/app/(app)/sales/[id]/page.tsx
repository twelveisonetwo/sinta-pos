import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Receipt, type ReceiptData } from "@/components/app/receipt";
import { formatBHD } from "@/lib/money";
import { formatDateTime } from "@/lib/format";
import { SALE_STATUS_LABELS, type SaleStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { STATUS_STYLE } from "../tabs";
import { SaleActions } from "./sale-actions";
import { AutoPrint, PrintButton } from "./print";

export const metadata = { title: "Receipt" };

export default async function SalePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ print?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { print } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: sale }, settings] = await Promise.all([
    supabase.from("sales").select(`
      id, receipt_number, created_at, status, item_count, subtotal_fils, discount_fils, tax_fils, tax_rate_bp, tax_inclusive,
      total_fils, amount_received_fils, change_fils, refunded_fils, payment_method, customer_name, customer_grade,
      customer_section, customer_level, notes, void_reason, voided_at,
      cashier:profiles!sales_cashier_id_fkey(full_name),
      sale_items(id, product_name, sku, unit_price_fils, quantity, line_total_fils, refunded_quantity),
      refunds(id, refund_number, kind, reason, amount_fils, restocked, created_at, by:profiles!refunds_created_by_fkey(full_name))
    `).eq("id", id).maybeSingle(),
    getSettings(),
  ]);
  if (!sale) notFound();

  const items = (sale.sale_items ?? []) as { id: string; product_name: string; sku: string | null; unit_price_fils: number; quantity: number; line_total_fils: number; refunded_quantity: number }[];
  const refunds = (sale.refunds ?? []) as unknown as { id: string; refund_number: string; kind: string; reason: string; amount_fils: number; restocked: boolean; created_at: string; by: { full_name: string } | null }[];
  const receipt: ReceiptData = {
    business: settings.business,
    taxLabel: settings.tax.label,
    receiptNumber: sale.receipt_number,
    createdAt: sale.created_at,
    cashier: (sale.cashier as unknown as { full_name: string } | null)?.full_name ?? "",
    student: { name: sale.customer_name, grade: sale.customer_grade, section: sale.customer_section },
    items: items.map((i) => ({ name: i.product_name, quantity: i.quantity, unitPrice: Number(i.unit_price_fils), lineTotal: Number(i.line_total_fils) })),
    subtotal: Number(sale.subtotal_fils),
    discount: Number(sale.discount_fils),
    tax: Number(sale.tax_fils),
    taxInclusive: sale.tax_inclusive,
    total: Number(sale.total_fils),
    received: Number(sale.amount_received_fils),
    change: Number(sale.change_fils),
    status: sale.status as SaleStatus,
    refunded: Number(sale.refunded_fils),
  };

  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      {print === "1" && <AutoPrint />}
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild><Link href="/sales" aria-label="Back to sales"><ArrowLeft /></Link></Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{sale.receipt_number}</h1>
            <p className="text-sm text-muted-foreground">{formatDateTime(sale.created_at)}</p>
          </div>
          <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", STATUS_STYLE[sale.status as SaleStatus])}>{SALE_STATUS_LABELS[sale.status as SaleStatus]}</span>
        </div>
        <div className="flex gap-2">
          <PrintButton />
          {user.role === "admin" && (
            <SaleActions
              saleId={sale.id}
              status={sale.status as SaleStatus}
              items={items.map((i) => ({ id: i.id, name: i.product_name, unitPrice: Number(i.unit_price_fils), quantity: i.quantity, refunded: i.refunded_quantity }))}
            />
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,380px)_1fr]">
        <Receipt data={receipt} />
        <div className="no-print space-y-4">
          <Card className="gap-3">
            <CardHeader><CardTitle className="text-base">Payment</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Info label="Total" value={formatBHD(receipt.total)} />
              <Info label="Cash in" value={formatBHD(receipt.received)} />
              <Info label="Change (cash out)" value={formatBHD(receipt.change)} />
              <Info label="Refunded" value={formatBHD(receipt.refunded)} />
            </CardContent>
          </Card>
          <Card className="gap-3">
            <CardHeader><CardTitle className="text-base">Student</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Info label="Name" value={sale.customer_name ?? "—"} />
              <Info label="Grade" value={sale.customer_grade ?? "—"} />
              <Info label="Section" value={sale.customer_section ?? "—"} />
              <Info label="Level" value={sale.customer_level ? { elementary: "Elementary", middle: "Middle school", high: "High school" }[sale.customer_level as string] ?? "—" : "—"} />
            </CardContent>
          </Card>
          <Card className="gap-3">
            <CardHeader><CardTitle className="text-base">Refunds and cancellations</CardTitle></CardHeader>
            <CardContent>
              {refunds.length === 0 ? (
                <p className="text-sm text-muted-foreground">None. Completed sales are never deleted; refunds and cancellations are recorded here.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {refunds.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                      <div>
                        <p className="font-medium">{r.refund_number} · {r.kind === "void" ? "Cancelled" : "Refund"}</p>
                        <p className="text-muted-foreground">{r.reason}</p>
                        <p className="text-xs text-muted-foreground">{formatDateTime(r.created_at)} by {r.by?.full_name ?? "—"}{r.restocked ? " · restocked" : ""}</p>
                      </div>
                      <span className="tabular font-semibold text-destructive">-{formatBHD(Number(r.amount_fils))}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="tabular font-medium">{value}</p>
    </div>
  );
}
