// Budget status (INV-21): spent = Σ expenses − Σ refunds in the budget currency
// (and category, if scoped) within the month. Transfers are never expenses.
import { Decimal } from "@/shared/money";

export type BudgetEntry = { kind: "EXPENSE" | "REFUND"; amount: string };

export type BudgetStatus = {
  limit: string;
  spent: string;
  remaining: string;
  /** 0..∞, floored at 0 when net refunds make spend negative. Display only. */
  percentUsed: number;
  overBudget: boolean;
  nearLimit: boolean;
};

export const NEAR_LIMIT_PERCENT = 80;

export function computeBudgetStatus(limitAmount: string, entries: readonly BudgetEntry[], minorUnits: number): BudgetStatus {
  const limit = new Decimal(limitAmount);
  const spent = entries.reduce(
    (acc, e) => (e.kind === "EXPENSE" ? acc.plus(e.amount) : acc.minus(e.amount)),
    new Decimal(0),
  );
  const remaining = limit.minus(spent);
  const used = Decimal.max(spent, 0).dividedBy(limit).times(100);
  return {
    limit: limit.toFixed(minorUnits),
    spent: spent.toFixed(minorUnits),
    remaining: remaining.toFixed(minorUnits),
    percentUsed: Number(used.toDecimalPlaces(1).toString()),
    overBudget: spent.gt(limit),
    nearLimit: used.gte(NEAR_LIMIT_PERCENT),
  };
}
