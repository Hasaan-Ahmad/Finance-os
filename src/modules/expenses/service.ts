// Expenses, refunds, categories, rules, financial accounts (EXPENSE-*, CATEGORY-*, ACCOUNT-001).
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/platform/db";
import { recordAudit } from "@/platform/audit";
import { isUniqueViolation } from "@/platform/action";
import { ConflictError, DomainRuleError, NotFoundError, ValidationError } from "@/platform/errors";
import { checkbox, calendarDate, currencyCode, decimalString, optionalText, parseInput, requiredText, uuid } from "@/platform/validation";
import { getCurrency } from "@/shared/currencies";
import { addDays, fromDbDate, toDbDate, todayInTimeZone } from "@/shared/dates";
import { Decimal, hasValidPrecision } from "@/shared/money";
import { actorOf, authorize, type WorkspaceContext } from "@/modules/workspace/context";
import { normalizeText, suggestCategory, type Rule } from "./domain/categorize";

function dec(value: Prisma.Decimal | string | number, places: number): string {
  return new Prisma.Decimal(typeof value === "object" ? value.toString() : String(value)).toFixed(places);
}

// ── Categories (CATEGORY-001) ─────────────────────────────────────────────

export async function listCategories(ctx: WorkspaceContext, opts: { includeArchived?: boolean } = {}) {
  authorize(ctx, "workspace.read");
  return prisma.expenseCategory.findMany({
    where: { workspaceId: ctx.workspaceId, ...(opts.includeArchived ? {} : { archivedAt: null }) },
    orderBy: [{ archivedAt: "asc" }, { position: "asc" }, { name: "asc" }],
  });
}

export async function createCategory(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "categories.manage");
  const { name } = parseInput(z.object({ name: requiredText(60, "Name") }), raw);
  try {
    await prisma.$transaction(async (tx) => {
      const max = await tx.expenseCategory.aggregate({ where: { workspaceId: ctx.workspaceId }, _max: { position: true } });
      const category = await tx.expenseCategory.create({
        data: { workspaceId: ctx.workspaceId, name, nameKey: name.toLowerCase(), position: (max._max.position ?? 0) + 1 },
      });
      await recordAudit(tx, {
        workspaceId: ctx.workspaceId,
        actor: actorOf(ctx),
        action: "category.created",
        entityType: "expense_category",
        entityId: category.id,
        summary: `Category "${name}" created`,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("A category with this name exists.", { name: "Already exists" });
    throw error;
  }
}

export async function renameCategory(ctx: WorkspaceContext, id: string, raw: unknown) {
  authorize(ctx, "categories.manage");
  const { name } = parseInput(z.object({ name: requiredText(60, "Name") }), raw);
  try {
    const result = await prisma.expenseCategory.updateMany({
      where: { id, workspaceId: ctx.workspaceId, isSystem: false },
      data: { name, nameKey: name.toLowerCase() },
    });
    if (result.count === 0) throw new NotFoundError("Category not found (system categories cannot be renamed).");
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("A category with this name exists.", { name: "Already exists" });
    throw error;
  }
}

export async function setCategoryArchived(ctx: WorkspaceContext, id: string, archived: boolean) {
  authorize(ctx, "categories.manage");
  const result = await prisma.expenseCategory.updateMany({
    where: { id, workspaceId: ctx.workspaceId, isSystem: false },
    data: { archivedAt: archived ? new Date() : null },
  });
  if (result.count === 0) throw new NotFoundError("Category not found (Uncategorized cannot be archived).");
}

// ── Rules (CATEGORY-002) ──────────────────────────────────────────────────

const ruleInput = z.object({
  matchField: z.enum(["DESCRIPTION", "PAYEE"]),
  matchType: z.enum(["CONTAINS", "STARTS_WITH", "EQUALS"]),
  pattern: requiredText(200, "Pattern"),
  categoryId: uuid,
  priority: z.coerce.number().int().min(0).max(10_000).default(100),
});

export async function listRules(ctx: WorkspaceContext) {
  authorize(ctx, "workspace.read");
  return prisma.categorizationRule.findMany({
    where: { workspaceId: ctx.workspaceId },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    include: { category: { select: { name: true } } },
  });
}

export async function createRule(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "rules.manage");
  const input = parseInput(ruleInput, raw);
  const pattern = normalizeText(input.pattern);
  if (!pattern) throw new ValidationError("Pattern has no searchable text.", { pattern: "Enter letters or numbers" });
  const category = await prisma.expenseCategory.findFirst({ where: { id: input.categoryId, workspaceId: ctx.workspaceId } });
  if (!category) throw new ValidationError("Category not found.", { categoryId: "Choose a category" });
  await prisma.$transaction(async (tx) => {
    const rule = await tx.categorizationRule.create({
      data: { workspaceId: ctx.workspaceId, ...input, pattern },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "rule.created",
      entityType: "categorization_rule",
      entityId: rule.id,
      summary: `Rule "${pattern}" → ${category.name} created`,
    });
  });
}

export async function deleteRule(ctx: WorkspaceContext, id: string) {
  authorize(ctx, "rules.manage");
  const result = await prisma.categorizationRule.deleteMany({ where: { id, workspaceId: ctx.workspaceId } });
  if (result.count === 0) throw new NotFoundError();
}

/** Category suggestion for a payee/description (rules → history), explainable. */
export async function suggestForExpense(ctx: WorkspaceContext, payee?: string | null, description?: string | null) {
  authorize(ctx, "workspace.read");
  const rules = await prisma.categorizationRule.findMany({
    where: { workspaceId: ctx.workspaceId, enabled: true, category: { archivedAt: null } },
    include: { category: { select: { name: true } } },
  });
  const normalizedPayee = normalizeText(payee);
  let history: { categoryId: string; categoryName: string; count: number }[] = [];
  if (normalizedPayee) {
    const since = addDays(todayInTimeZone(ctx.settings.timezone), -365);
    const grouped = await prisma.expense.groupBy({
      by: ["categoryId"],
      where: {
        workspaceId: ctx.workspaceId,
        deletedAt: null,
        categorySource: "USER",
        payee: { equals: payee!.trim(), mode: "insensitive" },
        expenseDate: { gte: toDbDate(since) },
      },
      _count: { _all: true },
    });
    const names = await prisma.expenseCategory.findMany({
      where: { workspaceId: ctx.workspaceId, id: { in: grouped.map((g) => g.categoryId) } },
      select: { id: true, name: true },
    });
    history = grouped.map((g) => ({
      categoryId: g.categoryId,
      categoryName: names.find((n) => n.id === g.categoryId)?.name ?? "",
      count: g._count._all,
    }));
  }
  return suggestCategory({
    payee,
    description,
    rules: rules.map(
      (r): Rule => ({
        id: r.id,
        priority: r.priority,
        matchField: r.matchField,
        matchType: r.matchType,
        pattern: r.pattern,
        categoryId: r.categoryId,
        categoryName: r.category.name,
        enabled: r.enabled,
      }),
    ),
    history,
  });
}

// ── Financial accounts (ACCOUNT-001) ──────────────────────────────────────

const accountInput = z.object({
  name: requiredText(100, "Name"),
  type: z.enum(["BANK", "CARD", "CASH", "OTHER"]),
  currency: currencyCode,
  institutionName: optionalText(100),
  last4: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(z.string().regex(/^\d{4}$/, { error: "Exactly 4 digits (never the full account number)" }).optional()),
});

export async function listAccounts(ctx: WorkspaceContext) {
  authorize(ctx, "workspace.read");
  return prisma.financialAccount.findMany({
    where: { workspaceId: ctx.workspaceId },
    orderBy: [{ archivedAt: "asc" }, { name: "asc" }],
  });
}

export async function createAccount(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "accounts.manage");
  const input = parseInput(accountInput, raw);
  await prisma.$transaction(async (tx) => {
    const account = await tx.financialAccount.create({
      data: {
        workspaceId: ctx.workspaceId,
        name: input.name,
        type: input.type,
        currency: input.currency,
        institutionName: input.institutionName ?? null,
        last4: input.last4 ?? null,
      },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "account.created",
      entityType: "financial_account",
      entityId: account.id,
      summary: `Account "${input.name}" created`,
    });
  });
}

export async function setAccountArchived(ctx: WorkspaceContext, id: string, archived: boolean) {
  authorize(ctx, "accounts.manage");
  const result = await prisma.financialAccount.updateMany({
    where: { id, workspaceId: ctx.workspaceId },
    data: { archivedAt: archived ? new Date() : null },
  });
  if (result.count === 0) throw new NotFoundError();
}

// ── Expenses (EXPENSE-001..006) ───────────────────────────────────────────

export const expenseInput = z.object({
  kind: z.enum(["EXPENSE", "REFUND"]),
  amount: decimalString,
  currency: currencyCode,
  expenseDate: calendarDate,
  categoryId: uuid,
  financialAccountId: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(uuid.optional()),
  payee: optionalText(200),
  description: optionalText(1000),
  paymentMethod: optionalText(50),
  notes: optionalText(5000),
  isRecurring: checkbox,
  idempotencyKey: z.string().trim().min(8).max(255).optional(),
});

async function validateExpense(ctx: WorkspaceContext, input: z.output<typeof expenseInput>) {
  const amount = new Decimal(input.amount);
  const { minorUnits } = getCurrency(input.currency);
  if (amount.lte(0)) throw new ValidationError("Amount must be greater than zero.", { amount: "Must be greater than zero" });
  if (!hasValidPrecision(amount, minorUnits)) {
    throw new ValidationError(`${input.currency} amounts allow ${minorUnits} decimal places.`, {
      amount: `At most ${minorUnits} decimal places`,
    });
  }
  const category = await prisma.expenseCategory.findFirst({ where: { id: input.categoryId, workspaceId: ctx.workspaceId } });
  if (!category) throw new ValidationError("Category not found.", { categoryId: "Choose a category" });
  if (input.financialAccountId) {
    // Single-column FK (optional relation): verify workspace ownership explicitly.
    const account = await prisma.financialAccount.findFirst({
      where: { id: input.financialAccountId, workspaceId: ctx.workspaceId },
    });
    if (!account) throw new ValidationError("Account not found.", { financialAccountId: "Choose an account" });
  }
  // Record why the category was chosen (INV-23): if it equals the deterministic
  // suggestion, keep the suggestion's source and reason; otherwise it is the user's choice.
  const suggestion = await suggestForExpense(ctx, input.payee, input.description);
  return suggestion && suggestion.categoryId === input.categoryId
    ? { categorySource: suggestion.source, categoryReason: suggestion.reason }
    : { categorySource: "USER" as const, categoryReason: null };
}

export async function createExpense(ctx: WorkspaceContext, raw: unknown): Promise<string> {
  authorize(ctx, "expenses.write");
  const input = parseInput(expenseInput, raw);
  if (input.idempotencyKey) {
    const existing = await prisma.expense.findUnique({
      where: { workspaceId_idempotencyKey: { workspaceId: ctx.workspaceId, idempotencyKey: input.idempotencyKey } },
      select: { id: true },
    });
    if (existing) return existing.id;
  }
  const provenance = await validateExpense(ctx, input);
  try {
    return await prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        data: {
          workspaceId: ctx.workspaceId,
          kind: input.kind,
          amount: input.amount,
          currency: input.currency,
          expenseDate: toDbDate(input.expenseDate),
          categoryId: input.categoryId,
          financialAccountId: input.financialAccountId ?? null,
          payee: input.payee ?? null,
          description: input.description ?? null,
          paymentMethod: input.paymentMethod ?? null,
          notes: input.notes ?? null,
          isRecurring: input.isRecurring,
          idempotencyKey: input.idempotencyKey ?? null,
          createdById: ctx.userId,
          ...provenance,
        },
      });
      await recordAudit(tx, {
        workspaceId: ctx.workspaceId,
        actor: actorOf(ctx),
        action: input.kind === "REFUND" ? "expense.refund_recorded" : "expense.created",
        entityType: "expense",
        entityId: expense.id,
        summary: input.kind === "REFUND" ? "Refund recorded" : "Expense recorded",
      });
      return expense.id;
    });
  } catch (error) {
    if (isUniqueViolation(error) && input.idempotencyKey) {
      const winner = await prisma.expense.findUnique({
        where: { workspaceId_idempotencyKey: { workspaceId: ctx.workspaceId, idempotencyKey: input.idempotencyKey } },
        select: { id: true },
      });
      if (winner) return winner.id;
    }
    throw error;
  }
}

export async function updateExpense(ctx: WorkspaceContext, id: string, expectedVersion: number, raw: unknown) {
  authorize(ctx, "expenses.write");
  const input = parseInput(expenseInput, raw);
  const provenance = await validateExpense(ctx, input);
  await prisma.$transaction(async (tx) => {
    const before = await tx.expense.findFirst({ where: { id, workspaceId: ctx.workspaceId, deletedAt: null } });
    if (!before) throw new NotFoundError("Expense not found.");
    const result = await tx.expense.updateMany({
      where: { id, workspaceId: ctx.workspaceId, version: expectedVersion, deletedAt: null },
      data: {
        kind: input.kind,
        amount: input.amount,
        currency: input.currency,
        expenseDate: toDbDate(input.expenseDate),
        categoryId: input.categoryId,
        financialAccountId: input.financialAccountId ?? null,
        payee: input.payee ?? null,
        description: input.description ?? null,
        paymentMethod: input.paymentMethod ?? null,
        notes: input.notes ?? null,
        isRecurring: input.isRecurring,
        version: { increment: 1 },
        ...(before.categoryId !== input.categoryId ? provenance : {}),
      },
    });
    if (result.count === 0) throw new ConflictError("VERSION_CONFLICT", "This expense was changed by someone else. Reload to continue.");
    const changes: Record<string, [string, string]> = {};
    if (before.amount.toString() !== new Decimal(input.amount).toString()) changes.amount = [before.amount.toString(), input.amount];
    if (fromDbDate(before.expenseDate) !== input.expenseDate) changes.expenseDate = [fromDbDate(before.expenseDate), input.expenseDate];
    if (before.categoryId !== input.categoryId) changes.categoryId = [before.categoryId, input.categoryId];
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: before.categoryId !== input.categoryId ? "expense.category_changed" : "expense.updated",
      entityType: "expense",
      entityId: id,
      summary: "Expense updated",
      changes,
    });
  });
}

/** Soft delete; restorable for 30 days (EXPENSE-005). */
export async function setExpenseDeleted(ctx: WorkspaceContext, id: string, deleted: boolean) {
  authorize(ctx, "expenses.write");
  await prisma.$transaction(async (tx) => {
    const result = await tx.expense.updateMany({
      where: { id, workspaceId: ctx.workspaceId, deletedAt: deleted ? null : { not: null } },
      data: { deletedAt: deleted ? new Date() : null, version: { increment: 1 } },
    });
    if (result.count === 0) throw new NotFoundError("Expense not found.");
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: deleted ? "expense.deleted" : "expense.restored",
      entityType: "expense",
      entityId: id,
      summary: deleted ? "Expense moved to recently deleted" : "Expense restored",
    });
  });
}

export async function getExpense(ctx: WorkspaceContext, id: string) {
  authorize(ctx, "workspace.read");
  const expense = await prisma.expense.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    include: { category: true, financialAccount: true },
  });
  if (!expense) throw new NotFoundError("Expense not found.");
  return expense;
}

export type ExpenseFilters = {
  from?: string;
  to?: string;
  categoryId?: string;
  currency?: string;
  kind?: "EXPENSE" | "REFUND";
  q?: string;
  deleted?: boolean;
};

export async function listExpenses(ctx: WorkspaceContext, filters: ExpenseFilters = {}, take = 200) {
  authorize(ctx, "workspace.read");
  const q = filters.q?.trim();
  const where: Prisma.ExpenseWhereInput = {
    workspaceId: ctx.workspaceId,
    deletedAt: filters.deleted ? { not: null } : null,
    ...(filters.from || filters.to
      ? {
          expenseDate: {
            ...(filters.from ? { gte: toDbDate(filters.from) } : {}),
            ...(filters.to ? { lte: toDbDate(filters.to) } : {}),
          },
        }
      : {}),
    ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
    ...(filters.currency ? { currency: filters.currency } : {}),
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(q
      ? {
          OR: [
            { payee: { contains: q, mode: "insensitive" } },
            { description: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [rows, totals] = await Promise.all([
    prisma.expense.findMany({
      where,
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      take: Math.min(take, 500),
      include: { category: { select: { name: true } }, financialAccount: { select: { name: true } } },
    }),
    prisma.expense.groupBy({ by: ["currency", "kind"], where, _sum: { amount: true } }),
  ]);
  // Totals per currency, net of refunds; never summed across currencies.
  const net = new Map<string, Prisma.Decimal>();
  for (const t of totals) {
    const current = net.get(t.currency) ?? new Prisma.Decimal(0);
    const amount = t._sum.amount ?? new Prisma.Decimal(0);
    net.set(t.currency, t.kind === "EXPENSE" ? current.plus(amount) : current.minus(amount));
  }
  return {
    items: rows.map((e) => {
      const { minorUnits } = getCurrency(e.currency);
      return {
        id: e.id,
        kind: e.kind,
        amount: dec(e.amount, minorUnits),
        currency: e.currency,
        expenseDate: fromDbDate(e.expenseDate),
        categoryName: e.category.name,
        categorySource: e.categorySource,
        accountName: e.financialAccount?.name ?? null,
        payee: e.payee,
        description: e.description,
        isRecurring: e.isRecurring,
        deletedAt: e.deletedAt,
      };
    }),
    totals: [...net.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, amount]) => ({ currency, net: amount.toFixed(getCurrency(currency).minorUnits) })),
  };
}

export { DomainRuleError };
