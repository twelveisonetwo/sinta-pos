import { assertFils, divRound, type Fils } from "./money";

export type SchoolLevel = "elementary" | "middle" | "high";

export interface CartProduct {
  id: string;
  name: string;
  sku: string | null;
  price_fils: Fils;
  track_inventory: boolean;
  stock: number;
  eligible_levels: SchoolLevel[];
}

export interface CartLine {
  product: CartProduct;
  quantity: number;
}

export interface TaxSettings {
  enabled: boolean;
  rate_bp: number; // basis points, 1000 = 10%
  inclusive: boolean;
  label?: string;
}

export interface CartTotals {
  itemCount: number;
  subtotal: Fils;
  discount: Fils;
  tax: Fils;
  total: Fils;
}

export const MAX_QTY = 10000;

export function lineTotal(line: CartLine): Fils {
  return assertFils(line.product.price_fils * line.quantity, "line total");
}

export function addToCart(lines: CartLine[], product: CartProduct, qty = 1): CartLine[] {
  const idx = lines.findIndex((l) => l.product.id === product.id);
  if (idx === -1) return [...lines, { product, quantity: Math.min(qty, MAX_QTY) }];
  return lines.map((l, i) => (i === idx ? { ...l, quantity: Math.min(l.quantity + qty, MAX_QTY) } : l));
}

export function setQuantity(lines: CartLine[], productId: string, qty: number): CartLine[] {
  if (!Number.isInteger(qty) || qty <= 0) return lines.filter((l) => l.product.id !== productId);
  return lines.map((l) => (l.product.id === productId ? { ...l, quantity: Math.min(qty, MAX_QTY) } : l));
}

export function removeFromCart(lines: CartLine[], productId: string): CartLine[] {
  return lines.filter((l) => l.product.id !== productId);
}

/** Mirrors the calculation inside public.complete_sale(). */
export function calculateTotals(lines: CartLine[], discount: Fils, tax: TaxSettings): CartTotals {
  const subtotal = lines.reduce((sum, l) => sum + lineTotal(l), 0);
  const itemCount = lines.reduce((sum, l) => sum + l.quantity, 0);
  const d = Math.max(0, Math.min(assertFils(discount, "discount"), subtotal));
  const taxable = subtotal - d;
  const rate = tax.enabled ? tax.rate_bp : 0;
  let taxFils = 0;
  let total = taxable;
  if (rate > 0) {
    if (tax.inclusive) {
      taxFils = divRound(taxable * rate, 10000 + rate);
    } else {
      taxFils = divRound(taxable * rate, 10000);
      total = taxable + taxFils;
    }
  }
  return { itemCount, subtotal, discount: d, tax: taxFils, total };
}

export interface PaymentState {
  received: Fils;
  change: Fils;
  remaining: Fils;
  sufficient: boolean;
}

export function calculatePayment(total: Fils, received: Fils | null): PaymentState {
  const r = received ?? 0;
  assertFils(total, "total");
  assertFils(r, "received");
  if (r >= total) return { received: r, change: r - total, remaining: 0, sufficient: total >= 0 && r >= 0 };
  return { received: r, change: 0, remaining: total - r, sufficient: false };
}

/** Quick cash suggestions: exact amount, then next round notes above the total. */
export function quickCashOptions(total: Fils, notes: Fils[]): Fils[] {
  const out = new Set<Fils>();
  if (total > 0) out.add(total);
  for (const step of [500, 1000, 5000, 10000, 20000]) {
    const rounded = Math.ceil(total / step) * step;
    if (rounded > total) out.add(rounded);
  }
  for (const n of notes) if (n >= total) out.add(n);
  return [...out].sort((a, b) => a - b).slice(0, 6);
}

export function isEligible(product: Pick<CartProduct, "eligible_levels">, level: SchoolLevel | null): boolean {
  if (!level) return true;
  return product.eligible_levels.includes(level);
}

export function stockProblem(line: CartLine, allowNegative: boolean): string | null {
  if (!line.product.track_inventory || allowNegative) return null;
  if (line.quantity > line.product.stock) {
    return `Only ${Math.max(0, line.product.stock)} left of ${line.product.name}`;
  }
  return null;
}
