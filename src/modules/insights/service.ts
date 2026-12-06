// Dashboard and spending analytics (INSIGHT-001..004). Per-currency only.
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/platform/db";
import { getCurrency } from "@/shared/currencies";
import { addDays, monthStart, nextMonthStart, todayInTimeZone } from "@/shared/dates";
import { authorize, type WorkspaceContext } from "@/modules/workspace/context";
import { receivablesSummary } from "@/modules/invoicing/service";

export type Period = { key: string; label: string; from: string; to: string };

export function periodsFor(today: string): Period[] {
  const thisMonth = monthStart(today);
  const lastMonthStart = monthStart(addDays(thisMonth, -1));
  return [
    { key: "this_month", label: "This month", from: thisMonth, to: today },
    { key: "last_month", label: "Last month", from: lastMonthStart, to: addDays(thisMonth, -1) },
    { key: "last_90", label: "Last 90 days", from: addDays(today, -89), to: today },
    { key: "ytd", label: "Year to date", from: `${today.slice(0, 4)}-01-01`, to: today },
    { key: "last_12m", label: "Last 12 months", from: monthStart(addDays(thisMonth, -335)), to: today },
  ];
}

function dec(value: Prisma.Decimal | number, places: number): string {
  return new Prisma.Decimal(value).toFixed(places);
}

export async function expenseTotals(ctx: WorkspaceContext, from: string, to: string) {
  const rows = await prisma.$queryRaw<{ currency: string; net: Prisma.Decimal }[]>`
    SELECT "currency",
      SUM(CASE WHEN "kind" = 'EXPENSE' THEN "amount" ELSE -"amount" END) AS net
    FROM "expense"
    WHERE "workspaceId" = ${ctx.workspaceId} AND "deletedAt" IS NULL
      AND "expenseDate" BETWEEN ${from}::date AND ${to}::date
    GROUP BY "currency" ORDER BY "currency"`;
  return rows.map((r) => ({ currency: r.currency, net: dec(r.net, getCurrency(r.currency).minorUnits) }));
}

export async function getDashboard(ctx: WorkspaceContext, periodKey?: string) {
  authorize(ctx, "workspace.read");
  const today = todayInTimeZone(ctx.settings.timezone);
  const periods = periodsFor(today);
  const period = periods.find((p) => p.key === periodKey) ?? periods[0]!;
  const [receivables, expenses] = await Promise.all([
    receivablesSummary(ctx, period.from, period.to),
    expenseTotals(ctx, period.from, period.to),
  ]);
  const currencies = [...new Set([...receivables.map((r) => r.currency), ...expenses.map((e) => e.currency)])].sort();
  return {
    today,
    period,
    periods,
    rows: currencies.map((currency) => {
      const r = receivables.find((x) => x.currency === currency);
      const zero = (0).toFixed(getCurrency(currency).minorUnits);
      return {
        currency,
        invoiced: r?.invoiced ?? zero,
        collected: r?.collected ?? zero,
        outstanding: r?.outstanding ?? zero,
        overdue: r?.overdue ?? zero,
        unappliedCredit: r?.unappliedCredit ?? zero,
        expenses: expenses.find((e) => e.currency === currency)?.net ?? zero,
      };
    }),
  };
}

/** Net spending per month for the last 12 months, per currency (INSIGHT-002). */
export async function monthlySpending(ctx: WorkspaceContext) {
  authorize(ctx, "workspace.read");
  const today = todayInTimeZone(ctx.settings.timezone);
  const firstMonth = monthStart(addDays(monthStart(today), -334));
  const rows = await prisma.$queryRaw<{ month: Date; currency: string; net: Prisma.Decimal }[]>`
    SELECT date_trunc('month', "expenseDate")::date AS month, "currency",
      SUM(CASE WHEN "kind" = 'EXPENSE' THEN "amount" ELSE -"amount" END) AS net
    FROM "expense"
    WHERE "workspaceId" = ${ctx.workspaceId} AND "deletedAt" IS NULL AND "expenseDate" >= ${firstMonth}::date
    GROUP BY 1, 2 ORDER BY 1`;
  const months: string[] = [];
  for (let m = firstMonth; m <= today; m = nextMonthStart(m)) months.push(m.slice(0, 7));
  const currencies = [...new Set(rows.map((r) => r.currency))].sort();
  return {
    months,
    currencies,
    series: currencies.map((currency) => ({
      currency,
      // Display copies for charts only (Recharts needs numbers); not authoritative.
      points: months.map((month) => {
        const row = rows.find((r) => r.currency === currency && r.month.toISOString().slice(0, 7) === month);
        return { month, value: row ? dec(row.net, getCurrency(currency).minorUnits) : null };
      }),
    })),
  };
}

/** Net spending by category for a period and currency (INSIGHT-003). */
export async function categoryBreakdown(ctx: WorkspaceContext, from: string, to: string, currency: string) {
  authorize(ctx, "workspace.read");
  const rows = await prisma.$queryRaw<{ categoryId: string; name: string; net: Prisma.Decimal }[]>`
    SELECT e."categoryId", c."name",
      SUM(CASE WHEN e."kind" = 'EXPENSE' THEN e."amount" ELSE -e."amount" END) AS net
    FROM "expense" e JOIN "expense_category" c ON c."id" = e."categoryId" AND c."workspaceId" = e."workspaceId"
    WHERE e."workspaceId" = ${ctx.workspaceId} AND e."deletedAt" IS NULL AND e."currency" = ${currency}
      AND e."expenseDate" BETWEEN ${from}::date AND ${to}::date
    GROUP BY 1, 2 HAVING SUM(CASE WHEN e."kind" = 'EXPENSE' THEN e."amount" ELSE -e."amount" END) > 0
    ORDER BY 3 DESC`;
  const minorUnits = getCurrency(currency).minorUnits;
  const total = rows.reduce((acc, r) => acc.plus(r.net), new Prisma.Decimal(0));
  return rows.map((r) => ({
    categoryId: r.categoryId,
    name: r.name,
    net: dec(r.net, minorUnits),
    share: total.isZero() ? 0 : Number(new Prisma.Decimal(r.net).dividedBy(total).times(100).toFixed(1)),
  }));
}

export async function overdueInvoices(ctx: WorkspaceContext, take = 5) {
  authorize(ctx, "workspace.read");
  const today = todayInTimeZone(ctx.settings.timezone);
  const rows = await prisma.$queryRaw<
    { id: string; number: string; customerName: string; dueDate: Date; currency: string; balance: Prisma.Decimal }[]
  >`
    SELECT i."id", i."number", c."displayName" AS "customerName", i."dueDate", i."currency",
      i."total" - COALESCE(a.paid, 0) AS balance
    FROM "invoice" i
    JOIN "customer" c ON c."id" = i."customerId" AND c."workspaceId" = i."workspaceId"
    LEFT JOIN (SELECT "invoiceId", SUM("amount") AS paid FROM "payment_allocation"
               WHERE "workspaceId" = ${ctx.workspaceId} AND "reversedAt" IS NULL GROUP BY 1) a ON a."invoiceId" = i."id"
    WHERE i."workspaceId" = ${ctx.workspaceId} AND i."status" = 'ISSUED' AND i."dueDate" < ${today}::date
      AND i."total" - COALESCE(a.paid, 0) > 0
    ORDER BY i."dueDate" ASC LIMIT ${take}`;
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    customerName: r.customerName,
    dueDate: r.dueDate.toISOString().slice(0, 10),
    currency: r.currency,
    balance: dec(r.balance, getCurrency(r.currency).minorUnits),
  }));
}
