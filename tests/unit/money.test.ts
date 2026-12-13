import { describe, expect, it } from "vitest";
import { divRound, filsToDecimalString, formatBHD, parseBHD } from "@/lib/money";

describe("BHD formatting (three decimals)", () => {
  it("formats fils as BD with three decimals", () => {
    expect(formatBHD(2500)).toBe("BD 2.500");
    expect(formatBHD(10000)).toBe("BD 10.000");
    expect(formatBHD(750)).toBe("BD 0.750");
    expect(formatBHD(5)).toBe("BD 0.005");
    expect(formatBHD(0)).toBe("BD 0.000");
    expect(formatBHD(1234567)).toBe("BD 1,234.567");
    expect(formatBHD(-3500)).toBe("-BD 3.500");
  });

  it("produces plain decimal strings for exports", () => {
    expect(filsToDecimalString(6500)).toBe("6.500");
    expect(filsToDecimalString(-300)).toBe("-0.300");
  });

  it("rejects non-integer fils", () => {
    expect(() => formatBHD(1.5)).toThrow();
  });
});

describe("parsing cashier input", () => {
  it("parses common forms without floating point", () => {
    expect(parseBHD("2.5")).toBe(2500);
    expect(parseBHD("2.500")).toBe(2500);
    expect(parseBHD(".75")).toBe(750);
    expect(parseBHD("10")).toBe(10000);
    expect(parseBHD("BD 6.500")).toBe(6500);
    expect(parseBHD("1,250.5")).toBe(1250500);
    expect(parseBHD("0.001")).toBe(1);
    expect(parseBHD(0.1 + 0.2)).toBe(300); // classic float issue handled
  });

  it("rejects bad input and more than three decimals", () => {
    expect(parseBHD("")).toBeNull();
    expect(parseBHD("abc")).toBeNull();
    expect(parseBHD("1.2345")).toBeNull();
    expect(parseBHD("1.2.3")).toBeNull();
    expect(parseBHD(".")).toBeNull();
  });
});

describe("rounding", () => {
  it("rounds half up like the database", () => {
    expect(divRound(5, 10)).toBe(1);
    expect(divRound(4, 10)).toBe(0);
    expect(divRound(15, 10)).toBe(2);
    expect(divRound(-15, 10)).toBe(-2);
  });
});
