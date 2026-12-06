// Invoice calculation, version calc_v1 (Architecture.md §13.2).
// Pure and isomorphic: the live preview and the server run the same function.
// The server never trusts client-computed totals (INV-04).
import {
  Decimal,
  MoneyError,
  allocateProportionally,
  hasValidPrecision,
  parseDecimal,
  roundToMinorUnits,
  sum,
  toAmountString,
  type RoundingMode,
} from "@/shared/money";

export const CALC_VERSION = "calc_v1";

export type DiscountType = "NONE" | "PERCENT" | "FIXED";

export type CalcTaxRate = {
  /** Tax rate id (for linking); grouping uses name + percent snapshot. */
  id: string;
  name: string;
  ratePercent: string;
};

export type CalcLineInput = {
  quantity: string;
  unitPrice: string;
  taxRates: readonly CalcTaxRate[];
};

export type CalcInput = {
  minorUnits: number;
  roundingMode: RoundingMode;
  discountType: DiscountType;
  discountValue: string;
  lines: readonly CalcLineInput[];
};

export type CalcLineResult = {
  lineSubtotal: string;
  allocatedDiscount: string;
  taxableAmount: string;
};

export type CalcTaxTotal = {
  name: string;
  ratePercent: string;
  taxableBase: string;
  taxAmount: string;
};

export type CalcResult = {
  calcVersion: typeof CALC_VERSION;
  lines: CalcLineResult[];
  subtotal: string;
  discountTotal: string;
  taxes: CalcTaxTotal[];
  taxTotal: string;
  total: string;
};

export class InvoiceCalculationError extends MoneyError {}

const HUNDRED = new Decimal(100);

/**
 * Calculation order (calc_v1):
 *  1. line subtotal = round(qty × unit price)
 *  2. subtotal = Σ line subtotals
 *  3. discount = round(subtotal × pct / 100) or fixed (≤ subtotal)
 *  4. discount allocated to lines proportionally (largest remainder)
 *  5. taxable per line = line subtotal − allocated discount
 *  6. tax per distinct rate = round(Σ taxable of lines with that rate × rate / 100)
 *  7. total = subtotal − discount + Σ taxes
 * Prices are tax-exclusive; taxes are not compounded.
 */
export function calculateInvoice(input: CalcInput): CalcResult {
  const { minorUnits, roundingMode } = input;
  const round = (value: Decimal) => roundToMinorUnits(value, minorUnits, roundingMode);
  const fmt = (value: Decimal) => toAmountString(value, minorUnits);

  // 1. Line subtotals
  const lineSubtotals = input.lines.map((line, index) => {
    const quantity = parseDecimal(line.quantity, `lines[${index}].quantity`);
    const unitPrice = parseDecimal(line.unitPrice, `lines[${index}].unitPrice`);
    if (quantity.lte(0)) {
      throw new InvoiceCalculationError("INVALID_QUANTITY", `Line ${index + 1}: quantity must be greater than zero`);
    }
    if (unitPrice.isNegative()) {
      throw new InvoiceCalculationError("INVALID_UNIT_PRICE", `Line ${index + 1}: unit price cannot be negative`);
    }
    return round(quantity.times(unitPrice));
  });

  // 2. Subtotal
  const subtotal = sum(lineSubtotals);

  // 3. Discount
  let discountTotal = new Decimal(0);
  if (input.discountType !== "NONE") {
    const value = parseDecimal(input.discountValue, "discountValue");
    if (value.isNegative()) {
      throw new InvoiceCalculationError("INVALID_DISCOUNT", "Discount cannot be negative");
    }
    if (input.discountType === "PERCENT") {
      if (value.gt(HUNDRED)) {
        throw new InvoiceCalculationError("INVALID_DISCOUNT", "Discount percentage cannot exceed 100");
      }
      discountTotal = round(subtotal.times(value).dividedBy(HUNDRED));
    } else {
      if (!hasValidPrecision(value, minorUnits)) {
        throw new InvoiceCalculationError(
          "INVALID_DISCOUNT_PRECISION",
          `Fixed discount cannot have more than ${minorUnits} decimal places for this currency`,
        );
      }
      if (value.gt(subtotal)) {
        throw new InvoiceCalculationError("DISCOUNT_EXCEEDS_SUBTOTAL", "Discount cannot exceed the subtotal");
      }
      discountTotal = value;
    }
  }

  // 4. Allocate discount across lines
  const allocated = allocateProportionally(discountTotal, lineSubtotals, minorUnits);

  // 5. Taxable amount per line
  const taxable = lineSubtotals.map((subtotalI, i) => subtotalI.minus(allocated[i]!));

  // 6. Taxes grouped by (name, percent) in first-appearance order
  const groups = new Map<string, { name: string; ratePercent: Decimal; base: Decimal }>();
  input.lines.forEach((line, i) => {
    const seen = new Set<string>();
    for (const rate of line.taxRates) {
      const percent = parseDecimal(rate.ratePercent, "ratePercent");
      if (percent.isNegative() || percent.gt(HUNDRED)) {
        throw new InvoiceCalculationError("INVALID_TAX_RATE", `Tax rate ${rate.name} must be between 0 and 100`);
      }
      const key = `${rate.name}|${percent.toString()}`;
      if (seen.has(key)) continue; // the same rate twice on one line counts once
      seen.add(key);
      const group = groups.get(key) ?? { name: rate.name, ratePercent: percent, base: new Decimal(0) };
      group.base = group.base.plus(taxable[i]!);
      groups.set(key, group);
    }
  });
  const taxes = [...groups.values()].map((group) => ({
    name: group.name,
    ratePercent: group.ratePercent,
    base: group.base,
    amount: round(group.base.times(group.ratePercent).dividedBy(HUNDRED)),
  }));
  const taxTotal = sum(taxes.map((t) => t.amount));

  // 7. Total
  const total = subtotal.minus(discountTotal).plus(taxTotal);

  return {
    calcVersion: CALC_VERSION,
    lines: lineSubtotals.map((lineSubtotal, i) => ({
      lineSubtotal: fmt(lineSubtotal),
      allocatedDiscount: fmt(allocated[i]!),
      taxableAmount: fmt(taxable[i]!),
    })),
    subtotal: fmt(subtotal),
    discountTotal: fmt(discountTotal),
    taxes: taxes.map((t) => ({
      name: t.name,
      ratePercent: t.ratePercent.toFixed(4),
      taxableBase: fmt(t.base),
      taxAmount: fmt(t.amount),
    })),
    taxTotal: fmt(taxTotal),
    total: fmt(total),
  };
}
