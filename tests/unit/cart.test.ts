import { describe, expect, it } from "vitest";
import {
  addToCart, calculatePayment, calculateTotals, isEligible, quickCashOptions,
  removeFromCart, setQuantity, stockProblem, type CartLine, type CartProduct,
} from "@/lib/cart";

const p = (id: string, price: number, extra: Partial<CartProduct> = {}): CartProduct => ({
  id, name: `Item ${id}`, sku: null, price_fils: price, track_inventory: true, stock: 100,
  eligible_levels: ["elementary", "middle", "high"], ...extra,
});
const noTax = { enabled: false, rate_bp: 0, inclusive: true };

describe("cart", () => {
  it("adds products and merges multiple quantities of the same product", () => {
    let lines: CartLine[] = [];
    lines = addToCart(lines, p("a", 1000));
    lines = addToCart(lines, p("a", 1000));
    lines = addToCart(lines, p("b", 300), 3);
    expect(lines).toHaveLength(2);
    expect(lines[0].quantity).toBe(2);
    expect(lines[1].quantity).toBe(3);
  });

  it("adjusts and removes quantities", () => {
    let lines = addToCart([], p("a", 1000));
    lines = setQuantity(lines, "a", 5);
    expect(lines[0].quantity).toBe(5);
    lines = setQuantity(lines, "a", 0);
    expect(lines).toHaveLength(0);
    lines = removeFromCart(addToCart([], p("x", 1)), "x");
    expect(lines).toHaveLength(0);
  });

  it("calculates line totals, subtotal and grand total in fils", () => {
    let lines = addToCart([], p("hair", 1500), 2); // 3.000
    lines = addToCart(lines, p("brac", 300), 3);   // 0.900
    lines = addToCart(lines, p("nail", 700));      // 0.700
    const t = calculateTotals(lines, 0, noTax);
    expect(t.subtotal).toBe(4600);
    expect(t.total).toBe(4600);
    expect(t.itemCount).toBe(6);
  });

  it("handles values that break floating point (0.1 + 0.2)", () => {
    const lines = addToCart(addToCart([], p("a", 100)), p("b", 200));
    expect(calculateTotals(lines, 0, noTax).total).toBe(300);
  });

  it("caps discount at the subtotal", () => {
    const lines = addToCart([], p("a", 1000));
    expect(calculateTotals(lines, 5000, noTax).total).toBe(0);
    expect(calculateTotals(lines, 250, noTax).total).toBe(750);
  });

  it("calculates inclusive and exclusive VAT with fils rounding", () => {
    const lines = addToCart([], p("a", 1000));
    const incl = calculateTotals(lines, 0, { enabled: true, rate_bp: 1000, inclusive: true });
    expect(incl.total).toBe(1000);
    expect(incl.tax).toBe(91); // 1000 * 10/110 = 90.909 -> 91
    const excl = calculateTotals(lines, 0, { enabled: true, rate_bp: 1000, inclusive: false });
    expect(excl.tax).toBe(100);
    expect(excl.total).toBe(1100);
  });
});

describe("cash payment", () => {
  it("calculates correct change (BD 10.000 for BD 6.500 gives BD 3.500)", () => {
    expect(calculatePayment(6500, 10000)).toEqual({ received: 10000, change: 3500, remaining: 0, sufficient: true });
  });

  it("exact payment gives zero change", () => {
    expect(calculatePayment(2500, 2500).change).toBe(0);
    expect(calculatePayment(2500, 2500).sufficient).toBe(true);
  });

  it("insufficient payment shows remaining balance and is blocked", () => {
    const s = calculatePayment(6500, 5000);
    expect(s.sufficient).toBe(false);
    expect(s.remaining).toBe(1500);
    expect(s.change).toBe(0);
    expect(calculatePayment(6500, null).remaining).toBe(6500);
  });

  it("suggests quick cash amounts at or above the total", () => {
    const opts = quickCashOptions(6500, [1000, 5000, 10000, 20000]);
    expect(opts[0]).toBe(6500);
    expect(opts.every((o) => o >= 6500)).toBe(true);
    expect(opts).toContain(10000);
  });
});

describe("school level eligibility and stock", () => {
  it("blocks elementary-only items for high school", () => {
    const nails = p("n", 600, { eligible_levels: ["elementary"] });
    expect(isEligible(nails, "elementary")).toBe(true);
    expect(isEligible(nails, "high")).toBe(false);
    expect(isEligible(nails, "middle")).toBe(false);
    expect(isEligible(nails, null)).toBe(true);
  });

  it("flags lines above available stock", () => {
    const line = { product: p("a", 300, { stock: 2 }), quantity: 3 };
    expect(stockProblem(line, false)).toMatch(/Only 2 left/);
    expect(stockProblem(line, true)).toBeNull();
    expect(stockProblem({ product: p("s", 1, { track_inventory: false, stock: 0 }), quantity: 9 }, false)).toBeNull();
  });
});
