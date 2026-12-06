import { describe, expect, it } from "vitest";
import { formatInvoiceNumber, periodYearFor, validateSeriesFormat } from "./numbering";
import { deriveDisplayStatus } from "./status";

describe("deriveDisplayStatus", () => {
  const base = { status: "ISSUED" as const, total: "100.00", dueDate: "2026-12-10", today: "2026-12-06" };

  it("draft and void", () => {
    expect(deriveDisplayStatus({ ...base, status: "DRAFT", amountPaid: "0" }).status).toBe("DRAFT");
    expect(deriveDisplayStatus({ ...base, status: "VOID", amountPaid: "0" }).status).toBe("VOID");
  });

  it("pending, partially paid and paid", () => {
    expect(deriveDisplayStatus({ ...base, amountPaid: "0" }).status).toBe("PENDING");
    expect(deriveDisplayStatus({ ...base, amountPaid: "40.00" }).status).toBe("PARTIALLY_PAID");
    expect(deriveDisplayStatus({ ...base, amountPaid: "100.00" }).status).toBe("PAID");
  });

  it("is not overdue on the due date, only the day after", () => {
    expect(deriveDisplayStatus({ ...base, amountPaid: "0", today: "2026-12-10" }).status).toBe("PENDING");
    expect(deriveDisplayStatus({ ...base, amountPaid: "0", today: "2026-12-11" }).status).toBe("OVERDUE");
  });

  it("overdue with partial payment keeps the partially-paid cue", () => {
    const result = deriveDisplayStatus({ ...base, amountPaid: "30", today: "2027-01-01" });
    expect(result).toMatchObject({ status: "OVERDUE", partiallyPaid: true });
  });

  it("a payment record alone never means paid (INV-12)", () => {
    expect(deriveDisplayStatus({ ...base, amountPaid: "99.99" }).status).toBe("PARTIALLY_PAID");
  });

  it("a zero-total issued invoice is paid", () => {
    expect(deriveDisplayStatus({ ...base, total: "0.00", amountPaid: "0" }).status).toBe("PAID");
  });

  it("PRD PAYMENT-002 canonical example: 100,000 then 40,000 then 30,000", () => {
    const inv = { ...base, total: "100000.00" };
    expect(deriveDisplayStatus({ ...inv, amountPaid: "40000.00" })).toMatchObject({ status: "PARTIALLY_PAID", balanceDue: "60000" });
    expect(deriveDisplayStatus({ ...inv, amountPaid: "70000.00" })).toMatchObject({ status: "PARTIALLY_PAID", balanceDue: "30000" });
    expect(deriveDisplayStatus({ ...inv, amountPaid: "100000.00" }).status).toBe("PAID");
  });
});

describe("invoice numbering", () => {
  const series = { prefix: "INV", separator: "-", includeYear: true, padding: 3 };

  it("formats INV-2026-001", () => {
    expect(formatInvoiceNumber(series, 2026, 1)).toBe("INV-2026-001");
  });

  it("grows past the padding instead of wrapping", () => {
    expect(formatInvoiceNumber(series, 2026, 1000)).toBe("INV-2026-1000");
  });

  it("supports series without year", () => {
    expect(formatInvoiceNumber({ ...series, includeYear: false, separator: "/" }, 0, 7)).toBe("INV/007");
  });

  it("uses the year of the invoice date", () => {
    expect(periodYearFor(series, "2026-12-30")).toBe(2026);
    expect(periodYearFor({ includeYear: false }, "2026-12-30")).toBe(0);
  });

  it("validates format settings", () => {
    expect(validateSeriesFormat(series)).toBeNull();
    expect(validateSeriesFormat({ ...series, prefix: "IN V" })).toMatch(/Prefix/);
    expect(validateSeriesFormat({ ...series, separator: "_" })).toMatch(/Separator/);
    expect(validateSeriesFormat({ ...series, padding: 9 })).toMatch(/Padding/);
  });
});
