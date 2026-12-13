/**
 * Money helpers for Bahraini Dinar (BHD).
 * All amounts are integer fils: 1 BHD = 1000 fils. Never use floats for money.
 */

export const FILS_PER_BHD = 1000;

export type Fils = number; // always a safe integer

export function assertFils(value: number, label = "amount"): Fils {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a whole number of fils`);
  }
  return value;
}

/** Format fils as "BD 2.500". Negative values become "-BD 2.500". */
export function formatBHD(fils: Fils, opts: { prefix?: boolean } = {}): string {
  assertFils(fils);
  const prefix = opts.prefix === false ? "" : "BD ";
  const negative = fils < 0;
  const abs = Math.abs(fils);
  const whole = Math.floor(abs / FILS_PER_BHD);
  const frac = abs % FILS_PER_BHD;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${prefix}${wholeStr}.${frac.toString().padStart(3, "0")}`;
}

/** Plain "2.500" (no prefix, no thousands separators) for CSV / sheets. */
export function filsToDecimalString(fils: Fils): string {
  assertFils(fils);
  const negative = fils < 0;
  const abs = Math.abs(fils);
  return `${negative ? "-" : ""}${Math.floor(abs / FILS_PER_BHD)}.${(abs % FILS_PER_BHD).toString().padStart(3, "0")}`;
}

/**
 * Parse user input such as "2.5", "2.500", "BD 10", ".750", "1,250.5" into fils.
 * Purely string based: no floating point. Returns null for invalid input
 * or more than three decimal places.
 */
export function parseBHD(input: string | number | null | undefined): Fils | null {
  if (input === null || input === undefined) return null;
  let s = String(input).trim();
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null;
    s = input.toFixed(3);
  }
  s = s.replace(/^(BHD|BD)\s*/i, "").replace(/\s*(BHD|BD)$/i, "").replace(/,/g, "").trim();
  if (s === "") return null;
  const m = /^(-)?(\d*)(?:\.(\d{0,3}))?$/.exec(s);
  if (!m) return null;
  const [, sign, wholeStr, fracStr = ""] = m;
  if (wholeStr === "" && fracStr === "") return null;
  const whole = wholeStr === "" ? 0 : Number(wholeStr);
  const frac = Number(fracStr.padEnd(3, "0") || "0");
  const value = whole * FILS_PER_BHD + frac;
  if (!Number.isSafeInteger(value)) return null;
  return sign ? -value : value;
}

/** Integer division rounded half-up, mirrors public.div_round() in SQL. */
export function divRound(num: number, den: number): number {
  assertFils(num, "numerator");
  if (!Number.isSafeInteger(den) || den <= 0) throw new Error("denominator must be a positive integer");
  if (num < 0) return -divRound(-num, den);
  return Math.floor((2 * num + den) / (2 * den));
}
