// Budgets and expenses (INV-21, EXPENSE-*), audit immutability.
import { describe, expect, it } from "vitest";
import { createTestWorkspace, prisma } from "./helpers";
import { createExpense, createRule, listCategories, setExpenseDeleted, suggestForExpense } from "@/modules/expenses/service";
import { getBudgetStatuses, upsertBudget } from "@/modules/budgets/service";

describe("budgets and expenses", () => {
  it("spent = expenses − refunds in the budget currency; other currencies excluded and reported", async () => {
    const { ctx } = await createTestWorkspace();
    const categories = await listCategories(ctx);
    const software = categories.find((c) => c.name === "Software")!;
    await upsertBudget(ctx, { categoryId: software.id, currency: "USD", monthlyLimit: "500.00", effectiveMonth: "2026-12" });
    const base = { currency: "USD", categoryId: software.id, expenseDate: "2026-12-03" };
    await createExpense(ctx, { ...base, kind: "EXPENSE", amount: "450.00" });
    await createExpense(ctx, { ...base, kind: "REFUND", amount: "50.00" });
    await createExpense(ctx, { ...base, kind: "EXPENSE", amount: "99.00", currency: "EUR" });
    const deleted = await createExpense(ctx, { ...base, kind: "EXPENSE", amount: "1000.00" });
    await setExpenseDeleted(ctx, deleted, true);

    const [status] = await getBudgetStatuses(ctx, "2026-12-01");
    expect(status).toMatchObject({ spent: "400.00", remaining: "100.00", percentUsed: 80, excludedOtherCurrency: 1 });
  });

  it("rejects amounts with too many decimals for the currency", async () => {
    const { ctx } = await createTestWorkspace();
    const [category] = await listCategories(ctx);
    await expect(
      createExpense(ctx, { kind: "EXPENSE", amount: "10.5", currency: "JPY", expenseDate: "2026-12-01", categoryId: category!.id }),
    ).rejects.toThrow(/0 decimal places/);
  });

  it("rule suggestions are explainable and recorded on the expense", async () => {
    const { ctx } = await createTestWorkspace();
    const subs = (await listCategories(ctx)).find((c) => c.name === "Subscriptions")!;
    await createRule(ctx, { matchField: "PAYEE", matchType: "CONTAINS", pattern: "Netflix", categoryId: subs.id });
    const suggestion = await suggestForExpense(ctx, "NETFLIX.COM", null);
    expect(suggestion).toMatchObject({ categoryId: subs.id, source: "RULE" });
    const id = await createExpense(ctx, {
      kind: "EXPENSE",
      amount: "15.99",
      currency: "USD",
      expenseDate: "2026-12-01",
      categoryId: subs.id,
      payee: "NETFLIX.COM",
    });
    const stored = await prisma.expense.findUniqueOrThrow({ where: { id } });
    expect(stored.categorySource).toBe("RULE");
    expect(stored.categoryReason).toMatch(/netflix/);
  });

  it("audit events are append-only", async () => {
    const { ctx } = await createTestWorkspace();
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { workspaceId: ctx.workspaceId } });
    await expect(prisma.auditEvent.update({ where: { id: event.id }, data: { summary: "tampered" } })).rejects.toThrow();
    await expect(prisma.auditEvent.delete({ where: { id: event.id } })).rejects.toThrow();
  });
});
