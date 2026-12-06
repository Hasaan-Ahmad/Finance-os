import { describe, expect, it } from "vitest";
import { validateAllocations, type LockedInvoice } from "./allocation";
import { computeBudgetStatus } from "@/modules/budgets/domain/budget";
import { allocateProportionally, Decimal } from "@/shared/money";

const invoice = (over: Partial<LockedInvoice> = {}): LockedInvoice => ({
  id: "inv1",
  number: "INV-2026-001",
  status: "ISSUED",
  customerId: "c1",
  currency: "USD",
  total: "100000.00",
  allocated: "0",
  ...over,
});

const payment = { amount: "40000.00", currency: "USD", customerId: "c1", minorUnits: 2, alreadyAllocated: "0" };

describe("validateAllocations", () => {
  it("accepts a valid partial allocation", () => {
    expect(validateAllocations(payment, [{ invoiceId: "inv1", amount: "40000.00" }], new Map([["inv1", invoice()]]))).toEqual([]);
  });

  it("rejects over-allocating an invoice (INV-13)", () => {
    const issues = validateAllocations(
      { ...payment, amount: "50000.00" },
      [{ invoiceId: "inv1", amount: "50000.00" }],
      new Map([["inv1", invoice({ allocated: "70000.00" })]]),
    );
    expect(issues[0]?.code).toBe("PAYMENT_OVER_ALLOCATION");
  });

  it("rejects allocating more than the payment (INV-14)", () => {
    const issues = validateAllocations(payment, [{ invoiceId: "inv1", amount: "40000.01" }], new Map([["inv1", invoice()]]));
    expect(issues.map((i) => i.code)).toContain("PAYMENT_EXCEEDED");
  });

  it("rejects other currency, customer, draft and void invoices", () => {
    const codes = (inv: LockedInvoice) =>
      validateAllocations(payment, [{ invoiceId: "inv1", amount: "1.00" }], new Map([["inv1", inv]])).map((i) => i.code);
    expect(codes(invoice({ currency: "EUR" }))).toContain("CURRENCY_MISMATCH");
    expect(codes(invoice({ customerId: "c2" }))).toContain("CUSTOMER_MISMATCH");
    expect(codes(invoice({ status: "DRAFT" }))).toContain("INVOICE_NOT_ISSUED");
    expect(codes(invoice({ status: "VOID" }))).toContain("INVOICE_NOT_ISSUED");
  });

  it("rejects too many decimals and duplicates", () => {
    const map = new Map([["inv1", invoice()]]);
    expect(validateAllocations(payment, [{ invoiceId: "inv1", amount: "1.001" }], map)[0]?.code).toBe("INVALID_PRECISION");
    expect(
      validateAllocations(payment, [{ invoiceId: "inv1", amount: "1" }, { invoiceId: "inv1", amount: "1" }], map).map((i) => i.code),
    ).toContain("DUPLICATE_INVOICE");
  });
});

describe("allocateProportionally (largest remainder)", () => {
  it("sums exactly to the total", () => {
    const parts = allocateProportionally(new Decimal("10.00"), [new Decimal(1), new Decimal(1), new Decimal(1)], 2);
    expect(parts.map((p) => p.toFixed(2))).toEqual(["3.34", "3.33", "3.33"]);
  });

  it("returns zeros for zero weights and zero total", () => {
    expect(allocateProportionally(new Decimal(0), [new Decimal(0)], 2).map((p) => p.toFixed(2))).toEqual(["0.00"]);
  });
});

describe("computeBudgetStatus (INV-21)", () => {
  it("refunds reduce spend and percentage floors at zero", () => {
    expect(
      computeBudgetStatus("500.00", [
        { kind: "EXPENSE", amount: "450.00" },
        { kind: "REFUND", amount: "50.00" },
      ], 2),
    ).toMatchObject({ spent: "400.00", remaining: "100.00", percentUsed: 80, overBudget: false, nearLimit: true });
    expect(computeBudgetStatus("100.00", [{ kind: "REFUND", amount: "20.00" }], 2)).toMatchObject({
      spent: "-20.00",
      percentUsed: 0,
    });
  });

  it("flags over budget", () => {
    expect(computeBudgetStatus("100.00", [{ kind: "EXPENSE", amount: "100.01" }], 2).overBudget).toBe(true);
  });
});
