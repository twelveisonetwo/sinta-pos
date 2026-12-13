import { describe, expect, it } from "vitest";
import { backoffMs } from "@/lib/sheets/worker";
import { HEADERS, SALES_KEY_COLUMN, columnLetter, inventoryStatus, money, text } from "@/lib/sheets/layout";

describe("sheet layout helpers", () => {
  it("computes column letters", () => {
    expect(columnLetter(0)).toBe("A");
    expect(columnLetter(25)).toBe("Z");
    expect(columnLetter(26)).toBe("AA");
    expect(SALES_KEY_COLUMN).toBe(columnLetter(HEADERS.sales.length - 1));
  });
  it("neutralises formula injection in text cells", () => {
    expect(text("=IMPORTXML(1)")).toBe("'=IMPORTXML(1)");
    expect(text("Aisha")).toBe("Aisha");
  });
  it("writes money with three decimals", () => {
    expect(money(600)).toBe("0.600");
    expect(money("12345")).toBe("12.345");
  });
  it("labels stock status", () => {
    expect(inventoryStatus({ current_stock: 0, min_stock: 2, track_inventory: true, status: "active" })).toBe("Out of stock");
    expect(inventoryStatus({ current_stock: 2, min_stock: 2, track_inventory: true, status: "active" })).toBe("Low stock");
    expect(inventoryStatus({ current_stock: 9, min_stock: 2, track_inventory: true, status: "active" })).toBe("In stock");
    expect(inventoryStatus({ current_stock: 0, min_stock: 0, track_inventory: false, status: "active" })).toBe("Service (no stock)");
  });
  it("backs off exponentially up to an hour", () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(20)).toBe(3_600_000);
  });
});
