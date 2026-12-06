import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { getBudgetStatuses } from "@/modules/budgets/service";
import { listCategories } from "@/modules/expenses/service";
import { addDays, monthStart, nextMonthStart, todayInTimeZone } from "@/shared/dates";
import { CURRENCIES } from "@/shared/currencies";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Money } from "@/components/money";
import { Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { upsertBudgetAction } from "../_actions/expenses";

export const dynamic = "force-dynamic";

export default async function BudgetsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ month?: string }> }) {
  const { slug } = await params;
  const { month: monthParam } = await searchParams;
  const ctx = await requireWorkspace(slug);
  const today = todayInTimeZone(ctx.settings.timezone);
  const month = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? `${monthParam}-01` : monthStart(today);
  const [budgets, categories] = await Promise.all([getBudgetStatuses(ctx, month), listCategories(ctx)]);
  const prev = monthStart(addDays(month, -1)).slice(0, 7);
  const next = nextMonthStart(month).slice(0, 7);
  const label = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}T00:00:00Z`));

  return (
    <>
      <PageHeader title="Budgets" description="Monthly limits. Spent = expenses minus refunds in the budget's currency. Transfers never count." />
      <div className="mb-4 flex items-center gap-3 text-sm">
        <Link className="text-accent hover:underline" href={`/w/${slug}/budgets?month=${prev}`}>
          ← {prev}
        </Link>
        <span className="font-medium">{label}</span>
        <Link className="text-accent hover:underline" href={`/w/${slug}/budgets?month=${next}`}>
          {next} →
        </Link>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Status" />
          {budgets.length === 0 ? (
            <EmptyState title="No budgets for this month" description="Create one on the right." />
          ) : (
            <ul className="divide-y divide-line">
              {budgets.map((b) => (
                <li key={b.id} className="px-5 py-4">
                  <div className="flex flex-wrap justify-between gap-2 text-sm">
                    <span className="font-medium">{b.categoryName}</span>
                    <span className="tabular">
                      <Money amount={b.spent} currency={b.currency} /> of <Money amount={b.limit} currency={b.currency} />
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-canvas" aria-hidden>
                    <div className={`h-full ${b.overBudget ? "bg-danger" : b.nearLimit ? "bg-warning" : "bg-accent"}`} style={{ width: `${Math.min(b.percentUsed, 100)}%` }} />
                  </div>
                  <p className="mt-1.5 text-xs text-muted">
                    {b.percentUsed}% used · Remaining <Money amount={b.remaining} currency={b.currency} />
                    {b.overBudget ? <strong className="text-danger"> · Over budget</strong> : b.nearLimit ? <strong className="text-warning"> · Near limit</strong> : null}
                    {b.excludedOtherCurrency > 0 ? ` · ${b.excludedOtherCurrency} expense(s) in other currencies not included` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {ctx.permissions.has("budgets.manage") ? (
          <Card className="p-5">
            <ActionForm action={upsertBudgetAction.bind(null, slug)} className="space-y-3">
              <p className="font-medium">Set a monthly budget</p>
              <SelectField
                name="categoryId"
                label="Scope"
                options={[{ value: "overall", label: "All spending" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
              />
              <SelectField name="currency" label="Currency" defaultValue={ctx.settings.defaultCurrency} options={CURRENCIES.map((c) => ({ value: c.code, label: c.code }))} />
              <TextField name="monthlyLimit" label="Monthly limit" inputMode="decimal" required />
              <TextField name="effectiveMonth" label="From month" type="month" defaultValue={month.slice(0, 7)} hint="Changing a limit applies from this month on; earlier months keep theirs." />
              <SubmitButton>Save budget</SubmitButton>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </>
  );
}
