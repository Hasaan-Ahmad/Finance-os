// Payments and allocations against PostgreSQL 18 (INV-13, INV-14, INV-17, INV-28).
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTestWorkspace, prisma } from "./helpers";
import { createCustomer } from "@/modules/customers/service";
import { createDraft, getInvoice, issueInvoice, voidInvoice } from "@/modules/invoicing/service";
import { recordPayment, reverseAllocation, voidPayment } from "@/modules/payments/service";
import type { WorkspaceContext } from "@/modules/workspace/context";

async function issued(ctx: WorkspaceContext, customerId: string, unitPrice: string, currency = "USD") {
  const id = await createDraft(ctx, {
    customerId,
    invoiceDate: "2026-12-01",
    dueDate: "2026-12-31",
    currency,
    discountType: "NONE",
    discountValue: "0",
    lines: [{ description: "Retainer", quantity: "1", unitPrice, taxRateIds: [] }],
  });
  await issueInvoice(ctx, id, 0);
  return id;
}

const pay = (customerId: string, amount: string, allocations: { invoiceId: string; amount: string }[], over = {}) => ({
  customerId,
  amount,
  currency: "USD",
  paymentDate: "2026-12-05",
  method: "BANK_TRANSFER",
  idempotencyKey: randomUUID(),
  allocations,
  ...over,
});

describe("payments", () => {
  it("PRD PAYMENT-002: 100,000 → 40,000 → 30,000 → 30,000 = paid", async () => {
    const { ctx } = await createTestWorkspace();
    const c = await createCustomer(ctx, { displayName: "Canonical" });
    const inv = await issued(ctx, c.id, "100000.00");
    await recordPayment(ctx, pay(c.id, "40000.00", [{ invoiceId: inv, amount: "40000.00" }]));
    let view = await getInvoice(ctx, inv);
    expect([view.displayStatus, view.balanceDue]).toEqual(["PARTIALLY_PAID", "60000.00"]);
    await recordPayment(ctx, pay(c.id, "30000.00", [{ invoiceId: inv, amount: "30000.00" }], { reference: "2" }));
    view = await getInvoice(ctx, inv);
    expect([view.displayStatus, view.balanceDue]).toEqual(["PARTIALLY_PAID", "30000.00"]);
    await recordPayment(ctx, pay(c.id, "30000.00", [{ invoiceId: inv, amount: "30000.00" }], { reference: "3" }));
    view = await getInvoice(ctx, inv);
    expect([view.displayStatus, view.balanceDue]).toEqual(["PAID", "0.00"]);
  });

  it("prevents over-allocation under concurrency (exactly one of two 60k payments succeeds)", async () => {
    const { ctx } = await createTestWorkspace();
    const c = await createCustomer(ctx, { displayName: "Race" });
    const inv = await issued(ctx, c.id, "100000.00");
    const results = await Promise.allSettled([
      recordPayment(ctx, pay(c.id, "60000.00", [{ invoiceId: inv, amount: "60000.00" }], { reference: "a" })),
      recordPayment(ctx, pay(c.id, "60000.00", [{ invoiceId: inv, amount: "60000.00" }], { reference: "b" })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(rejected.reason)).toMatch(/exceeds the remaining balance/);
  });

  it("the database rejects over-allocation even if application checks are bypassed", async () => {
    const { ctx } = await createTestWorkspace();
    const c = await createCustomer(ctx, { displayName: "Bypass" });
    const inv = await issued(ctx, c.id, "100.00");
    const { paymentId } = await recordPayment(ctx, pay(c.id, "500.00", []));
    await expect(
      prisma.paymentAllocation.create({
        data: { workspaceId: ctx.workspaceId, paymentId, invoiceId: inv, amount: "150.00", createdById: ctx.userId },
      }),
    ).rejects.toThrow(/INV-13/);
  });

  it("idempotency: the same submission twice creates one payment (INV-17)", async () => {
    const { ctx } = await createTestWorkspace();
    const c = await createCustomer(ctx, { displayName: "Twice" });
    const body = pay(c.id, "10.00", []);
    const [a, b] = await Promise.all([recordPayment(ctx, body), recordPayment(ctx, body)]);
    expect(a.paymentId).toBe(b.paymentId);
    expect(await prisma.payment.count({ where: { workspaceId: ctx.workspaceId } })).toBe(1);
  });

  it("warns about likely duplicates unless confirmed", async () => {
    const { ctx } = await createTestWorkspace();
    const c = await createCustomer(ctx, { displayName: "Dupes" });
    await recordPayment(ctx, pay(c.id, "10.00", [], { reference: "TX1" }));
    await expect(recordPayment(ctx, pay(c.id, "10.00", [], { reference: "TX1" }))).rejects.toThrow(/duplicate/);
    await expect(recordPayment(ctx, pay(c.id, "10.00", [], { reference: "TX1", confirmDuplicate: true }))).resolves.toBeTruthy();
  });

  it("rejects currency mismatch and other customers' invoices", async () => {
    const { ctx } = await createTestWorkspace();
    const c1 = await createCustomer(ctx, { displayName: "One" });
    const c2 = await createCustomer(ctx, { displayName: "Two" });
    const eur = await issued(ctx, c1.id, "50.00", "EUR");
    await expect(recordPayment(ctx, pay(c1.id, "50.00", [{ invoiceId: eur, amount: "50.00" }]))).rejects.toThrow(/EUR/);
    const other = await issued(ctx, c2.id, "50.00");
    await expect(recordPayment(ctx, pay(c1.id, "50.00", [{ invoiceId: other, amount: "50.00" }]))).rejects.toThrow(/different customer/);
  });

  it("void is blocked while allocations exist; voiding the payment reverses them (INV-28)", async () => {
    const { ctx } = await createTestWorkspace();
    const c = await createCustomer(ctx, { displayName: "Voids" });
    const inv = await issued(ctx, c.id, "80.00");
    const { paymentId } = await recordPayment(ctx, pay(c.id, "80.00", [{ invoiceId: inv, amount: "80.00" }]));
    await expect(voidInvoice(ctx, inv, { reason: "Mistake" })).rejects.toThrow(/Reverse them/);
    await voidPayment(ctx, paymentId, { reason: "Bounced" });
    expect((await getInvoice(ctx, inv)).displayStatus).toBe("PENDING");
    await voidInvoice(ctx, inv, { reason: "Mistake" });
    expect((await getInvoice(ctx, inv)).displayStatus).toBe("VOID");
    // Payments and allocations are never hard-deleted.
    await expect(prisma.payment.delete({ where: { id: paymentId } })).rejects.toThrow();
  });

  it("reversing one allocation turns it into unapplied credit", async () => {
    const { ctx } = await createTestWorkspace();
    const c = await createCustomer(ctx, { displayName: "Reverse" });
    const inv = await issued(ctx, c.id, "20.00");
    await recordPayment(ctx, pay(c.id, "20.00", [{ invoiceId: inv, amount: "20.00" }]));
    const allocation = await prisma.paymentAllocation.findFirstOrThrow({ where: { invoiceId: inv } });
    await reverseAllocation(ctx, allocation.id);
    expect((await getInvoice(ctx, inv)).balanceDue).toBe("20.00");
    await expect(reverseAllocation(ctx, allocation.id)).rejects.toThrow(/already reversed/);
  });
});
