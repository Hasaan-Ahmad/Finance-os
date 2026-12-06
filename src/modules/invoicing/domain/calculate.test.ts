import { describe, expect, it } from "vitest";
import { Decimal } from "@/shared/money";
import { calculateInvoice, type CalcInput } from "./calculate";

const VAT17 = { id: "t1", name: "VAT", ratePercent: "17" };
const CITY2 = { id: "t2", name: "City tax", ratePercent: "2" };

function usd(partial: Partial<CalcInput>): CalcInput {
  return { minorUnits: 2, roundingMode: "HALF_UP", discountType: "NONE", discountValue: "0", lines: [], ...partial };
}

describe("calculateInvoice (calc_v1)", () => {
  it("PRD INVOICE-003 example 1: USD with 10% discount and 17% tax on one line", () => {
    const result = calculateInvoice(
      usd({
        discountType: "PERCENT",
        discountValue: "10",
        lines: [
          { quantity: "3", unitPrice: "33.333", taxRates: [VAT17] },
          { quantity: "1", unitPrice: "50.00", taxRates: [] },
        ],
      }),
    );
    expect(result.lines.map((l) => l.lineSubtotal)).toEqual(["100.00", "50.00"]);
    expect(result.subtotal).toBe("150.00");
    expect(result.discountTotal).toBe("15.00");
    expect(result.lines.map((l) => l.allocatedDiscount)).toEqual(["10.00", "5.00"]);
    expect(result.taxes).toEqual([{ name: "VAT", ratePercent: "17.0000", taxableBase: "90.00", taxAmount: "15.30" }]);
    expect(result.total).toBe("150.30");
  });

  it("PRD INVOICE-003 example 2: JPY rounds half up to whole yen", () => {
    const result = calculateInvoice({
      minorUnits: 0,
      roundingMode: "HALF_UP",
      discountType: "NONE",
      discountValue: "0",
      lines: [{ quantity: "3", unitPrice: "333.5", taxRates: [] }],
    });
    expect(result.lines[0]!.lineSubtotal).toBe("1001");
    expect(result.total).toBe("1001");
  });

  it("PRD INVOICE-003 example 3: KWD keeps three decimals", () => {
    const result = calculateInvoice({
      minorUnits: 3,
      roundingMode: "HALF_UP",
      discountType: "NONE",
      discountValue: "0",
      lines: [{ quantity: "2", unitPrice: "1.2345", taxRates: [] }],
    });
    expect(result.lines[0]!.lineSubtotal).toBe("2.469");
  });

  it("rejects a fixed discount larger than the subtotal", () => {
    expect(() =>
      calculateInvoice(
        usd({ discountType: "FIXED", discountValue: "200.00", lines: [{ quantity: "1", unitPrice: "100", taxRates: [] }] }),
      ),
    ).toThrow(/cannot exceed the subtotal/);
  });

  it("rejects a fixed discount with more decimals than the currency allows", () => {
    expect(() =>
      calculateInvoice(
        usd({ discountType: "FIXED", discountValue: "1.005", lines: [{ quantity: "1", unitPrice: "100", taxRates: [] }] }),
      ),
    ).toThrow(/decimal places/);
  });

  it("rejects a percentage discount above 100", () => {
    expect(() =>
      calculateInvoice(usd({ discountType: "PERCENT", discountValue: "101", lines: [{ quantity: "1", unitPrice: "1", taxRates: [] }] })),
    ).toThrow(/cannot exceed 100/);
  });

  it("rejects zero quantity and negative prices", () => {
    expect(() => calculateInvoice(usd({ lines: [{ quantity: "0", unitPrice: "1", taxRates: [] }] }))).toThrow(/quantity/);
    expect(() => calculateInvoice(usd({ lines: [{ quantity: "1", unitPrice: "-1", taxRates: [] }] }))).toThrow(/negative/);
  });

  it("never uses floating point: 0.1 + 0.2 = 0.30", () => {
    const result = calculateInvoice(
      usd({
        lines: [
          { quantity: "1", unitPrice: "0.1", taxRates: [] },
          { quantity: "1", unitPrice: "0.2", taxRates: [] },
        ],
      }),
    );
    expect(result.total).toBe("0.30");
  });

  it("produces one tax total per distinct rate, rounding once per rate", () => {
    const result = calculateInvoice(
      usd({
        lines: [
          { quantity: "1", unitPrice: "0.05", taxRates: [VAT17, CITY2] },
          { quantity: "1", unitPrice: "0.05", taxRates: [VAT17] },
        ],
      }),
    );
    // VAT: 0.10 × 17% = 0.017 → 0.02 (rounded once, not 0.01 + 0.01)
    expect(result.taxes).toEqual([
      { name: "VAT", ratePercent: "17.0000", taxableBase: "0.10", taxAmount: "0.02" },
      { name: "City tax", ratePercent: "2.0000", taxableBase: "0.05", taxAmount: "0.00" },
    ]);
    expect(result.total).toBe("0.12");
  });

  it("HALF_EVEN rounding mode rounds ties to even", () => {
    const result = calculateInvoice({
      minorUnits: 0,
      roundingMode: "HALF_EVEN",
      discountType: "NONE",
      discountValue: "0",
      lines: [{ quantity: "1", unitPrice: "2.5", taxRates: [] }],
    });
    expect(result.total).toBe("2");
  });

  it("an invoice discounted to zero totals zero", () => {
    const result = calculateInvoice(
      usd({ discountType: "PERCENT", discountValue: "100", lines: [{ quantity: "1", unitPrice: "99.99", taxRates: [VAT17] }] }),
    );
    expect(result.total).toBe("0.00");
  });

  // Property-style check of INV-06 over pseudo-random inputs (seeded, deterministic).
  it("INV-06 holds for randomized invoices", () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    for (let run = 0; run < 300; run++) {
      const lineCount = 1 + Math.floor(rand() * 6);
      const lines = Array.from({ length: lineCount }, () => ({
        quantity: (1 + Math.floor(rand() * 20)).toString() + (rand() > 0.5 ? ".5" : ""),
        unitPrice: (rand() * 1000).toFixed(4),
        taxRates: rand() > 0.5 ? [VAT17] : rand() > 0.5 ? [VAT17, CITY2] : [],
      }));
      const discountType = rand() > 0.6 ? "PERCENT" : rand() > 0.5 ? "FIXED" : "NONE";
      const discountValue = discountType === "PERCENT" ? (rand() * 100).toFixed(2) : discountType === "FIXED" ? "1.00" : "0";
      const r = calculateInvoice(usd({ lines, discountType, discountValue }));

      const subtotal = r.lines.reduce((a, l) => a.plus(l.lineSubtotal), new Decimal(0));
      const allocated = r.lines.reduce((a, l) => a.plus(l.allocatedDiscount), new Decimal(0));
      const taxes = r.taxes.reduce((a, t) => a.plus(t.taxAmount), new Decimal(0));
      expect(subtotal.toFixed(2)).toBe(r.subtotal);
      expect(allocated.toFixed(2)).toBe(r.discountTotal);
      expect(taxes.toFixed(2)).toBe(r.taxTotal);
      expect(new Decimal(r.subtotal).minus(r.discountTotal).plus(r.taxTotal).toFixed(2)).toBe(r.total);
      for (const line of r.lines) {
        expect(new Decimal(line.allocatedDiscount).gte(0)).toBe(true);
        expect(new Decimal(line.taxableAmount).gte(0)).toBe(true);
      }
    }
  });
});
