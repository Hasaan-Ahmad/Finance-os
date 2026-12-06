// Monthly budgets (BUDGET-001/002). Spend computed on read from expenses (INV-21).
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/platform/db";
import { recordAudit } from "@/platform/audit";
import { DomainRuleError, NotFoundError, ValidationError } from "@/platform/errors";
import { currencyCode, decimalString, parseInput } from "@/platform/validation";
import { getCurrency } from "@/shared/currencies";
import { fromDbDate, monthStart, nextMonthStart, toDbDate } from "@/shared/dates";
import { Decimal, hasValidPrecision } from "@/shared/money";
import { actorOf, authorize, type WorkspaceContext } from "@/modules/workspace/context";
import { computeBudgetStatus, type BudgetStatus } from "./domain/budget";

const budgetInput = z.object({
  categoryId: z
    .string()
    .optional()
    .transform((v) => (v && v !== "overall" ? v : undefined)),
  currency: currencyCode,
  monthlyLimit: decimalString,
  effectiveMonth: z.string().regex(/^\d{4}-\d{2}$/, { error: "Use YYYY-MM" }),
});

/** Create a budget, or change its limit from a month onward (history kept per month). */
export async function upsertBudget(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "budgets.manage");
  const input = parseInput(budgetInput, raw);
  const limit = new Decimal(input.monthlyLimit);
  const { minorUnits } = getCurrency(input.currency);
  if (limit.lte(0) || !hasValidPrecision(limit, minorUnits)) {
    throw new ValidationError("Enter a positive limit.", { monthlyLimit: `Positive, at most ${minorUnits} decimals` });
  }
  if (input.categoryId) {
    const category = await prisma.expenseCategory.findFirst({ where: { id: input.categoryId, workspaceId: ctx.workspaceId } });
    if (!category) throw new ValidationError("Category not found.", { categoryId: "Choose a category" });
  }
  const month = `${input.effectiveMonth}-01`;
  await prisma.$transaction(async (tx) => {
    let budget = await tx.budget.findFirst({
      where: { workspaceId: ctx.workspaceId, categoryId: input.categoryId ?? null, currency: input.currency, endedAt: null },
    });
    if (!budget) {
      budget = await tx.budget.create({
        data: {
          workspaceId: ctx.workspaceId,
          categoryId: input.categoryId ?? null,
          currency: input.currency,
          monthlyLimit: input.monthlyLimit,
          effectiveFrom: toDbDate(month),
        },
      });
    } else {
      await tx.budget.update({ where: { id: budget.id }, data: { monthlyLimit: input.monthlyLimit } });
      // Limit changes apply from the chosen month forward; earlier materialized months keep theirs.
      await tx.budgetPeriod.deleteMany({ where: { budgetId: budget.id, month: { gte: toDbDate(month) } } });
    }
    await tx.budgetPeriod.upsert({
      where: { budgetId_month: { budgetId: budget.id, month: toDbDate(month) } },
      create: { budgetId: budget.id, workspaceId: ctx.workspaceId, month: toDbDate(month), limitAmount: input.monthlyLimit },
      update: { limitAmount: input.monthlyLimit },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "budget.set",
      entityType: "budget",
      entityId: budget.id,
      summary: `Budget set to ${input.currency} ${input.monthlyLimit} from ${input.effectiveMonth}`,
    });
  });
}

export async function endBudget(ctx: WorkspaceContext, id: string, month: string) {
  authorize(ctx, "budgets.manage");
  const result = await prisma.budget.updateMany({
    where: { id, workspaceId: ctx.workspaceId, endedAt: null },
    data: { endedAt: toDbDate(monthStart(month)) },
  });
  if (result.count === 0) throw new NotFoundError();
}

export type BudgetView = BudgetStatus & {
  id: string;
  categoryId: string | null;
  categoryName: string;
  currency: string;
  excludedOtherCurrency: number;
};

/** Budget status for a month ("YYYY-MM-01"). */
export async function getBudgetStatuses(ctx: WorkspaceContext, month: string): Promise<BudgetView[]> {
  authorize(ctx, "workspace.read");
  const start = monthStart(month);
  const end = nextMonthStart(month);
  const budgets = await prisma.budget.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      effectiveFrom: { lte: toDbDate(start) },
      OR: [{ endedAt: null }, { endedAt: { gt: toDbDate(start) } }],
    },
    include: { category: { select: { name: true } }, periods: { orderBy: { month: "desc" } } },
    orderBy: [{ categoryId: { sort: "asc", nulls: "first" } }],
  });
  if (budgets.length === 0) return [];

  const grouped = await prisma.expense.groupBy({
    by: ["categoryId", "currency", "kind"],
    where: { workspaceId: ctx.workspaceId, deletedAt: null, expenseDate: { gte: toDbDate(start), lt: toDbDate(end) } },
    _sum: { amount: true },
    _count: { _all: true },
  });

  return budgets.map((b) => {
    // Limit in effect: the latest materialized period at or before this month.
    const period = b.periods.find((p) => fromDbDate(p.month) <= start);
    const limit = (period?.limitAmount ?? b.monthlyLimit).toString();
    const relevant = grouped.filter((g) => b.categoryId === null || g.categoryId === b.categoryId);
    const entries = relevant
      .filter((g) => g.currency === b.currency)
      .map((g) => ({ kind: g.kind, amount: (g._sum.amount ?? new Prisma.Decimal(0)).toString() }));
    const excluded = relevant.filter((g) => g.currency !== b.currency).reduce((acc, g) => acc + g._count._all, 0);
    return {
      id: b.id,
      categoryId: b.categoryId,
      categoryName: b.category?.name ?? "All spending",
      currency: b.currency,
      excludedOtherCurrency: excluded,
      ...computeBudgetStatus(limit, entries, getCurrency(b.currency).minorUnits),
    };
  });
}

export { DomainRuleError };
