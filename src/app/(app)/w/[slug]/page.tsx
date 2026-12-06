import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { getDashboard, monthlySpending, overdueInvoices } from "@/modules/insights/service";
import { getBudgetStatuses } from "@/modules/budgets/service";
import { monthStart } from "@/shared/dates";
import { Money, formatDate } from "@/components/money";
import { Card, CardHeader, EmptyState, LinkButton, PageHeader, Stat } from "@/components/ui/primitives";
import { SpendingChart } from "./spending-chart";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ period?: string }>;
}) {
  const { slug } = await params;
  const { period: periodKey } = await searchParams;
  const ctx = await requireWorkspace(slug);
  const dashboard = await getDashboard(ctx, periodKey);
  const [overdue, budgets, spending] = await Promise.all([
    overdueInvoices(ctx),
    getBudgetStatuses(ctx, monthStart(dashboard.today)),
    monthlySpending(ctx),
  ]);
  const canWrite = ctx.permissions.has("invoices.write_draft");

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`${dashboard.period.label}: ${formatDate(dashboard.period.from)} – ${formatDate(dashboard.period.to)}`}
        actions={
          canWrite ? (
            <>
              <LinkButton href={`/w/${slug}/invoices/new`}>New invoice</LinkButton>
              <LinkButton variant="secondary" href={`/w/${slug}/expenses/new`}>
                Add expense
              </LinkButton>
            </>
          ) : null
        }
      />
      <nav aria-label="Period" className="mb-6 flex flex-wrap gap-1.5">
        {dashboard.periods.map((p) => (
          <Link
            key={p.key}
            href={`/w/${slug}?period=${p.key}`}
            aria-current={p.key === dashboard.period.key ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-xs ${p.key === dashboard.period.key ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:bg-surface"}`}
          >
            {p.label}
          </Link>
        ))}
      </nav>

      {dashboard.rows.length === 0 ? (
        <Card>
          <EmptyState
            title="Nothing here yet"
            description="Create your first invoice or record an expense. Figures appear per currency; different currencies are never added together."
            action={canWrite ? <LinkButton href={`/w/${slug}/invoices/new`}>Create your first invoice</LinkButton> : null}
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {dashboard.rows.map((row) => (
            <section key={row.currency} aria-label={`Figures in ${row.currency}`}>
              <h2 className="mb-2 text-sm font-medium text-muted">{row.currency}</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Stat label="Invoiced" value={<Money amount={row.invoiced} currency={row.currency} />} hint="Issued invoices dated in this period. Not cash received." />
                <Stat label="Collected" value={<Money amount={row.collected} currency={row.currency} />} hint="Payments received in this period." />
                <Stat label="Outstanding" value={<Money amount={row.outstanding} currency={row.currency} />} hint="Unpaid balance of issued invoices, as of today." />
                <Stat
                  label="Overdue"
                  value={<Money amount={row.overdue} currency={row.currency} />}
                  hint="Outstanding balance past its due date, as of today."
                  tone={Number(row.overdue) > 0 ? "danger" : undefined}
                />
                <Stat label="Expenses (net)" value={<Money amount={row.expenses} currency={row.currency} />} hint="Recorded expenses minus refunds in this period." />
              </div>
              {Number(row.unappliedCredit) > 0 ? (
                <p className="mt-2 text-xs text-muted">
                  Unapplied customer credit: <Money amount={row.unappliedCredit} currency={row.currency} /> (not subtracted from outstanding).
                </p>
              ) : null}
            </section>
          ))}
          <p className="text-xs text-faint">
            Collected minus expenses is cash-based and is not accounting profit. Amounts in different currencies are never summed.
          </p>
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Overdue invoices" />
          {overdue.length === 0 ? (
            <EmptyState title="No overdue invoices" />
          ) : (
            <ul className="divide-y divide-line">
              {overdue.map((inv) => (
                <li key={inv.id} className="flex items-center justify-between px-5 py-3 text-sm">
                  <div>
                    <Link href={`/w/${slug}/invoices/${inv.id}`} className="font-medium hover:underline">
                      {inv.number}
                    </Link>
                    <p className="text-xs text-muted">
                      {inv.customerName} · due {formatDate(inv.dueDate)}
                    </p>
                  </div>
                  <Money amount={inv.balance} currency={inv.currency} className="text-danger" />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Budgets this month" actions={<LinkButton size="sm" variant="secondary" href={`/w/${slug}/budgets`}>Manage</LinkButton>} />
          {budgets.length === 0 ? (
            <EmptyState title="No budgets yet" description="Set monthly limits per category to track spending." />
          ) : (
            <ul className="divide-y divide-line">
              {budgets.map((b) => (
                <li key={b.id} className="px-5 py-3 text-sm">
                  <div className="flex justify-between">
                    <span className="font-medium">{b.categoryName}</span>
                    <span className="tabular text-muted">
                      <Money amount={b.spent} currency={b.currency} /> / <Money amount={b.limit} currency={b.currency} />
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas" aria-hidden>
                    <div
                      className={`h-full ${b.overBudget ? "bg-danger" : b.nearLimit ? "bg-warning" : "bg-accent"}`}
                      style={{ width: `${Math.min(b.percentUsed, 100)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {b.percentUsed}% used{b.overBudget ? " — over budget" : b.nearLimit ? " — near limit" : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {spending.series.length > 0 ? (
        <Card className="mt-6">
          <CardHeader title="Monthly spending" description="Net of refunds, last 12 months, per currency." />
          <div className="p-5">
            <SpendingChart months={spending.months} series={spending.series} />
          </div>
        </Card>
      ) : null}
    </>
  );
}
