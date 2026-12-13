import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toCsv } from "@/lib/csv";
import { filsToDecimalString as d } from "@/lib/money";
import { localDateString } from "@/lib/format";
import { readFilters, salesQuery } from "@/app/(app)/sales/query";

const BATCH = 1000;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.json({ error: "Only administrators can export" }, { status: 403 });
  const filters = readFilters(Object.fromEntries(req.nextUrl.searchParams));
  const supabase = await createClient();
  const rows: (string | number | null)[][] = [];
  const tz = "Asia/Bahrain";
  const fmtDate = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const fmtTime = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

  for (let from = 0; from < 100_000; from += BATCH) {
    const { data, error } = await salesQuery(
      supabase, filters,
      "id, receipt_number, created_at, status, subtotal_fils, discount_fils, tax_fils, total_fils, amount_received_fils, change_fils, refunded_fils, payment_method, customer_name, customer_grade, customer_section, customer_level, cashier:profiles!sales_cashier_id_fkey(full_name), sale_items(product_name, sku, quantity, unit_price_fils, line_total_fils, refunded_quantity)",
    ).range(from, from + BATCH - 1);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    for (const s of (data ?? []) as unknown as Record<string, unknown>[]) {
      const created = new Date(s.created_at as string);
      for (const i of s.sale_items as Record<string, unknown>[]) {
        rows.push([
          s.receipt_number as string, s.id as string, fmtDate.format(created), fmtTime.format(created),
          (s.cashier as { full_name: string } | null)?.full_name ?? "", s.customer_name as string, s.customer_grade as string,
          s.customer_section as string, s.customer_level as string, i.product_name as string, i.sku as string,
          i.quantity as number, d(Number(i.unit_price_fils)), d(Number(i.line_total_fils)), d(Number(s.subtotal_fils)),
          d(Number(s.discount_fils)), d(Number(s.tax_fils)), d(Number(s.total_fils)), d(Number(s.amount_received_fils)),
          d(Number(s.change_fils)), s.payment_method as string, s.status as string, i.refunded_quantity as number, d(Number(s.refunded_fils)),
        ]);
      }
    }
    if (!data || data.length < BATCH) break;
  }

  const csv = toCsv(
    ["Receipt Number", "Transaction ID", "Date", "Time", "Cashier", "Student Name", "Grade", "Section", "Level", "Product Name", "SKU",
      "Quantity", "Unit Price", "Line Total", "Subtotal", "Discount", "Tax", "Grand Total", "Amount Received (Cash In)",
      "Change (Cash Out)", "Payment Method", "Status", "Refunded Qty", "Sale Refunded Amount"],
    rows,
  );
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sales-${localDateString()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
