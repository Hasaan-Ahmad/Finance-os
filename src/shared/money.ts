// Money primitives. INV-01: authoritative amounts are never JavaScript numbers.
// Amounts travel as decimal strings ("1234.50") and are computed with Decimal.
// This module is isomorphic (used by the live preview and the server).
import DecimalBase from "decimal.js";

/** Decimal constructor with generous precision for intermediate results. */
export const Decimal = DecimalBase.clone({
  precision: 40,
  rounding: DecimalBase.ROUND_HALF_UP,
  toExpNeg: -30,
  toExpPos: 40,
});
export type Decimal = InstanceType<typeof Decimal>;

export type RoundingMode = "HALF_UP" | "HALF_EVEN";

const ROUNDING: Record<RoundingMode, DecimalBase.Rounding> = {
  HALF_UP: DecimalBase.ROUND_HALF_UP, // half away from zero
  HALF_EVEN: DecimalBase.ROUND_HALF_EVEN,
};

/** Strict decimal string: optional minus, up to 15 integer digits, up to 4 decimals. */
export const AMOUNT_PATTERN = /^-?\d{1,15}(\.\d{1,4})?$/;

export class MoneyError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "MoneyError";
  }
}

/** Parse a decimal string into a Decimal. Never accepts JS numbers. */
export function parseDecimal(value: string, field = "amount"): Decimal {
  const trimmed = value.trim();
  if (!AMOUNT_PATTERN.test(trimmed)) {
    throw new MoneyError("INVALID_DECIMAL", `${field} must be a decimal number with at most 4 decimal places`);
  }
  return new Decimal(trimmed);
}

export function roundToMinorUnits(value: Decimal, minorUnits: number, mode: RoundingMode): Decimal {
  return value.toDecimalPlaces(minorUnits, ROUNDING[mode]);
}

/** True when `value` has no more decimal places than the currency allows. */
export function hasValidPrecision(value: Decimal, minorUnits: number): boolean {
  return value.decimalPlaces() <= minorUnits;
}

/** Fixed-point string with exactly `minorUnits` decimals (for storage/DTOs). */
export function toAmountString(value: Decimal, minorUnits: number): string {
  return value.toFixed(minorUnits);
}

export function sum(values: readonly Decimal[]): Decimal {
  return values.reduce((acc, v) => acc.plus(v), new Decimal(0));
}

/**
 * Distribute `total` across `weights` proportionally using the largest-remainder
 * method at `minorUnits` precision, so that the parts sum to `total` exactly.
 * Ties are broken by lower index (line position). Requires total >= 0, weights >= 0.
 */
export function allocateProportionally(total: Decimal, weights: readonly Decimal[], minorUnits: number): Decimal[] {
  if (total.isNegative()) {
    throw new MoneyError("NEGATIVE_ALLOCATION", "Cannot allocate a negative amount");
  }
  const weightSum = sum(weights);
  if (weightSum.isZero()) {
    if (!total.isZero()) {
      throw new MoneyError("ALLOCATION_WITHOUT_WEIGHT", "Cannot allocate a positive amount across zero weights");
    }
    return weights.map(() => new Decimal(0));
  }
  const unit = new Decimal(1).dividedBy(new Decimal(10).pow(minorUnits));
  const raw = weights.map((w) => total.times(w).dividedBy(weightSum));
  const floors = raw.map((r) => r.dividedBy(unit).floor().times(unit));
  let remainderUnits = total.minus(sum(floors)).dividedBy(unit).round().toNumber();
  const order = raw
    .map((r, index) => ({ index, fraction: r.minus(floors[index]!) }))
    .sort((a, b) => {
      const cmp = b.fraction.comparedTo(a.fraction);
      return cmp !== 0 ? cmp : a.index - b.index;
    });
  const result = [...floors];
  for (const { index } of order) {
    if (remainderUnits <= 0) break;
    result[index] = result[index]!.plus(unit);
    remainderUnits -= 1;
  }
  return result;
}

/**
 * Format an amount string for display only. Uses Intl with the currency's
 * minor units. The Number conversion here is display-only (never stored).
 */
export function formatMoney(amount: string, currency: string, locale = "en-US", minorUnits?: number): string {
  try {
    const formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: minorUnits,
      maximumFractionDigits: minorUnits,
    });
    // formatToParts on a string keeps precision in modern engines.
    return formatter.format(amount as unknown as number);
  } catch {
    return `${currency} ${amount}`;
  }
}
