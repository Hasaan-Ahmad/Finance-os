// Workspace isolation (Architecture §12.5) — release-blocking.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTestWorkspace, prisma } from "./helpers";
import { createCustomer, getCustomer, updateCustomer } from "@/modules/customers/service";
import { createDraft, getInvoice, issueInvoice, listInvoices, voidInvoice } from "@/modules/invoicing/service";
import { recordPayment } from "@/modules/payments/service";
import { createExpense, getExpense, listCategories } from "@/modules/expenses/service";
import { NotFoundError } from "@/platform/errors";

describe("workspace isolation", async () => {
  const a = await createTestWorkspace();
  const b = await createTestWorkspace();
  const customerA = await createCustomer(a.ctx, { displayName: "Secret customer" });
  const invoiceA = await createDraft(a.ctx, {
    customerId: customerA.id,
    invoiceDate: "2026-12-01",
    dueDate: "2026-12-31",
    currency: "USD",
    discountType: "NONE",
    discountValue: "0",
    lines: [{ description: "Confidential", quantity: "1", unitPrice: "100", taxRateIds: [] }],
  });
  await issueInvoice(a.ctx, invoiceA, 0);
  const [categoryA] = await listCategories(a.ctx);

  it("cannot read another workspace's records (404 semantics)", async () => {
    await expect(getCustomer(b.ctx, customerA.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getInvoice(b.ctx, invoiceA)).rejects.toBeInstanceOf(NotFoundError);
    const listed = await listInvoices(b.ctx, { q: "Secret" });
    expect(listed.items).toHaveLength(0);
  });

  it("cannot modify or transition another workspace's records", async () => {
    await expect(updateCustomer(b.ctx, customerA.id, 0, { displayName: "Hacked" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(voidInvoice(b.ctx, invoiceA, { reason: "hack" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("cannot reference another workspace's records from its own", async () => {
    await expect(
      createDraft(b.ctx, {
        customerId: customerA.id,
        invoiceDate: "2026-12-01",
        dueDate: "2026-12-31",
        currency: "USD",
        discountType: "NONE",
        discountValue: "0",
        lines: [{ description: "x", quantity: "1", unitPrice: "1", taxRateIds: [] }],
      }),
    ).rejects.toThrow(/Customer not found/);
    const customerB = await createCustomer(b.ctx, { displayName: "B" });
    await expect(
      recordPayment(b.ctx, {
        customerId: customerB.id,
        amount: "100.00",
        currency: "USD",
        paymentDate: "2026-12-05",
        method: "CASH",
        idempotencyKey: randomUUID(),
        allocations: [{ invoiceId: invoiceA, amount: "100.00" }],
      }),
    ).rejects.toThrow(/Invoice not found/);
    await expect(
      createExpense(b.ctx, { kind: "EXPENSE", amount: "1.00", currency: "USD", expenseDate: "2026-12-01", categoryId: categoryA!.id }),
    ).rejects.toThrow(/Category not found/);
  });

  it("the database rejects cross-workspace references directly (composite FKs)", async () => {
    await expect(
      prisma.invoice.create({
        data: {
          workspaceId: b.workspaceId,
          customerId: customerA.id,
          invoiceDate: new Date("2026-12-01"),
          dueDate: new Date("2026-12-01"),
          currency: "USD",
          createdById: b.ctx.userId,
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.expense.create({
        data: {
          workspaceId: b.workspaceId,
          amount: "1.00",
          currency: "USD",
          expenseDate: new Date("2026-12-01"),
          categoryId: categoryA!.id,
          createdById: b.ctx.userId,
        },
      }),
    ).rejects.toThrow();
  });

  it("expenses are scoped too", async () => {
    const id = await createExpense(a.ctx, {
      kind: "EXPENSE",
      amount: "12.50",
      currency: "USD",
      expenseDate: "2026-12-02",
      categoryId: categoryA!.id,
    });
    await expect(getExpense(b.ctx, id)).rejects.toBeInstanceOf(NotFoundError);
  });
});
