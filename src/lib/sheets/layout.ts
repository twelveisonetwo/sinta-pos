import { filsToDecimalString } from "@/lib/money";
import type { Cell } from "./types";

const TZ = "Asia/Bahrain";

export const TABS = {
  products: "Product Catalogue",
  sales: "Sales Transactions",
  inventory: "Inventory",
  daily: "Daily Sales",
  monthly: "Monthly Reports",
} as const;

export const HEADERS: Record<keyof typeof TABS, string[]> = {
  products: ["Product ID", "Product Name", "SKU", "Category", "Price (BHD)", "Current Stock", "Minimum Stock",
    "Product Status", "Available To", "Last Updated"],
  sales: ["Receipt Number", "Transaction ID", "Date", "Time", "Cashier", "Student Name", "Grade", "Section", "Level",
    "Product Name", "SKU", "Quantity", "Unit Price", "Line Total", "Subtotal", "Discount", "Tax", "Grand Total",
    "Amount Received (Cash In)", "Change (Cash Out)", "Payment Method", "Status", "Record Type", "Line Item ID"],
  inventory: ["Product ID", "Product Name", "Opening Stock", "Stock Added", "Stock Sold", "Stock Adjustments",
    "Current Stock", "Minimum Stock", "Stock Status", "Last Updated"],
  daily: ["Date", "Total Transactions", "Total Items Sold", "Gross Sales", "Discounts", "Taxes", "Refunds", "Net Sales"],
  monthly: ["Month", "Total Revenue", "Total Transactions", "Total Items Sold", "Best-Selling Products", "Inventory Summary"],
};

/** Zero-based column indexes holding BHD amounts (formatted 0.000 in the sheet). */
export const MONEY_COLUMNS: Record<keyof typeof TABS, number[]> = {
  products: [4],
  sales: [12, 13, 14, 15, 16, 17, 18, 19],
  inventory: [],
  daily: [3, 4, 5, 6, 7],
  monthly: [1],
};

export const SALES_KEY_COLUMN = columnLetter(HEADERS.sales.length - 1);

export function columnLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Text cells are sent USER_ENTERED; neutralise anything that could be read as a formula. */
export function text(v: string | null | undefined): string {
  if (v === null || v === undefined) return "";
  return /^[=+\-@]/.test(v) ? `'${v}` : v;
}

export function money(fils: number | string | null | undefined): string {
  return filsToDecimalString(Number(fils ?? 0));
}

function parts(iso: string) {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(d);
  return { date, time };
}

export function dateTime(iso: string): string {
  const p = parts(iso);
  return `${p.date} ${p.time}`;
}

const LEVEL: Record<string, string> = { elementary: "Elementary", middle: "Middle", high: "High school" };

export interface ProductRow {
  product_id: string; name: string; sku: string | null; category: string | null; price_fils: number | string;
  current_stock: number; min_stock: number; status: string; eligible_levels: string[]; track_inventory: boolean; updated_at: string;
}
export function productRow(r: ProductRow): Cell[] {
  return [r.product_id, text(r.name), text(r.sku), text(r.category), money(r.price_fils),
    r.track_inventory ? r.current_stock : "Service", r.track_inventory ? r.min_stock : "",
    r.status.charAt(0).toUpperCase() + r.status.slice(1),
    r.eligible_levels.length === 3 ? "All" : r.eligible_levels.map((l) => LEVEL[l] ?? l).join(", "),
    dateTime(r.updated_at)];
}

export interface SaleLineRow {
  line_key: string; record_type: string; receipt_number: string; transaction_id: string; created_at: string;
  cashier: string; customer_name: string | null; customer_grade: string | null; customer_section: string | null;
  customer_level: string | null; product_name: string; sku: string | null; quantity: number;
  unit_price_fils: number | string; line_total_fils: number | string; subtotal_fils: number | string;
  discount_fils: number | string; tax_fils: number | string; total_fils: number | string;
  amount_received_fils: number | string; change_fils: number | string; payment_method: string; status: string;
}
export function saleRow(r: SaleLineRow): Cell[] {
  const { date, time } = parts(r.created_at);
  return [text(r.receipt_number), r.transaction_id, date, time, text(r.cashier), text(r.customer_name),
    text(r.customer_grade), text(r.customer_section), r.customer_level ? LEVEL[r.customer_level] ?? r.customer_level : "",
    text(r.product_name), text(r.sku), r.quantity, money(r.unit_price_fils), money(r.line_total_fils),
    money(r.subtotal_fils), money(r.discount_fils), money(r.tax_fils), money(r.total_fils),
    money(r.amount_received_fils), money(r.change_fils), r.payment_method === "cash" ? "Cash" : r.payment_method,
    r.status, r.record_type, r.line_key];
}

export interface InventoryRow {
  product_id: string; name: string; opening_stock: number; stock_added: number; stock_sold: number;
  stock_adjustments: number; current_stock: number; min_stock: number; track_inventory: boolean; status: string; updated_at: string;
}
export function inventoryStatus(r: Pick<InventoryRow, "current_stock" | "min_stock" | "track_inventory" | "status">): string {
  if (r.status === "archived") return "Archived";
  if (!r.track_inventory) return "Service (no stock)";
  if (r.current_stock <= 0) return "Out of stock";
  if (r.current_stock <= r.min_stock) return "Low stock";
  return "In stock";
}
export function inventoryRow(r: InventoryRow): Cell[] {
  return [r.product_id, text(r.name), r.opening_stock, r.stock_added, r.stock_sold, r.stock_adjustments,
    r.current_stock, r.min_stock, inventoryStatus(r), dateTime(r.updated_at)];
}

export interface DailyRow {
  day: string; transactions: number | string; items_sold: number | string; gross_fils: number | string;
  discount_fils: number | string; tax_fils: number | string; refunds_fils: number | string; net_fils: number | string;
}
export function dailyRow(r: DailyRow): Cell[] {
  const day = typeof r.day === "string" ? r.day.slice(0, 10) : new Date(r.day).toISOString().slice(0, 10);
  return [day, Number(r.transactions), Number(r.items_sold), money(r.gross_fils), money(r.discount_fils),
    money(r.tax_fils), money(r.refunds_fils), money(r.net_fils)];
}

/** Last row of the Daily Sales tab: every day added up. */
export function dailyTotalRow(rows: DailyRow[]): Cell[] {
  const sum = (k: keyof DailyRow) => rows.reduce((t, r) => t + Number(r[k] ?? 0), 0);
  return ["TOTAL (all time)", sum("transactions"), sum("items_sold"), money(sum("gross_fils")), money(sum("discount_fils")),
    money(sum("tax_fils")), money(sum("refunds_fils")), money(sum("net_fils"))];
}

export interface MonthlyRow {
  month: string; revenue_fils: number | string; transactions: number | string; items_sold: number | string;
  best_sellers: string; inventory_summary: string;
}
export function monthlyRow(r: MonthlyRow): Cell[] {
  return [text(r.month), money(r.revenue_fils), Number(r.transactions), Number(r.items_sold), text(r.best_sellers), text(r.inventory_summary)];
}

/** Last row of the Monthly Reports tab: every month added up. */
export function monthlyTotalRow(rows: MonthlyRow[]): Cell[] {
  const sum = (k: keyof MonthlyRow) => rows.reduce((t, r) => t + Number(r[k] ?? 0), 0);
  return ["TOTAL (all time)", money(sum("revenue_fils")), sum("transactions"), sum("items_sold"), "", ""];
}
