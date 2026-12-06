import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { listCategories, listExpenses } from "@/modules/expenses/service";
import { addDays, monthStart, todayInTimeZone } from "@/shared/dates";
import { Money, formatDate } from "@/components/money";
import { Badge, Card, EmptyState, Input, LinkButton, PageHeader, Select, Table, Td, Th } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export default async function ExpensesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ from?: string; to?: string; categoryId?: string; q?: string; deleted?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const ctx = await requireWorkspace(slug);
  const today = todayInTimeZone(ctx.settings.timezone);
  const from = sp.from ?? monthStart(addDays(monthStart(today), -1));
  const to = sp.to ?? today;
  const [{ items, totals }, categories] = await Promise.all([
    listExpenses(ctx, { from, to, categoryId: sp.categoryId || undefined, q: sp.q, deleted: sp.deleted === "1" }),
    listCategories(ctx, { includeArchived: true }),
  ]);
  const canWrite = ctx.permissions.has("expenses.write");

  return (
    <>
      <PageHeader
        title="Expenses"
        description="Manual expenses and refunds. Refunds reduce spending; transfers between your own accounts are never expenses."
        actions={canWrite ? <LinkButton href={`/w/${slug}/expenses/new`}>Add expense</LinkButton> : null}
      />
      <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
        <label className="text-xs text-muted">
          From
          <Input type="date" name="from" defaultValue={from} className="mt-1 w-40" />
        </label>
        <label className="text-xs text-muted">
          To
          <Input type="date" name="to" defaultValue={to} className="mt-1 w-40" />
        </label>
        <label className="text-xs text-muted">
          Category
          <Select name="categoryId" defaultValue={sp.categoryId ?? ""} className="mt-1 w-44">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs text-muted">
          Search
          <Input name="q" defaultValue={sp.q} placeholder="Payee or description" className="mt-1 w-48" />
        </label>
        <label className="flex items-center gap-1.5 pb-2.5 text-xs text-muted">
          <input type="checkbox" name="deleted" value="1" defaultChecked={sp.deleted === "1"} /> Recently deleted
        </label>
        <button type="submit" className="pb-2.5 text-sm text-accent hover:underline">
          Apply
        </button>
      </form>
      {totals.length > 0 ? (
        <div className="mb-4 flex flex-wrap gap-4 text-sm">
          {totals.map((t) => (
            <span key={t.currency}>
              Net {t.currency}: <Money amount={t.net} currency={t.currency} className="font-semibold" />
            </span>
          ))}
        </div>
      ) : null}
      <Card>
        {items.length === 0 ? (
          <EmptyState title="No expenses in this range" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Payee</Th>
                <Th>Category</Th>
                <Th>Account</Th>
                <Th className="text-right">Amount</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((e) => (
                <tr key={e.id} className="hover:bg-canvas">
                  <Td className="whitespace-nowrap">
                    <Link href={`/w/${slug}/expenses/${e.id}`} className="hover:underline">
                      {formatDate(e.expenseDate)}
                    </Link>
                  </Td>
                  <Td>
                    {e.payee ?? <span className="text-faint">—</span>}
                    {e.description ? <span className="block text-xs text-muted">{e.description}</span> : null}
                  </Td>
                  <Td>
                    {e.categoryName}
                    {e.categorySource === "RULE" || e.categorySource === "HISTORY" ? (
                      <Badge tone="accent" className="ml-1.5" title="Category was suggested automatically">
                        {e.categorySource === "RULE" ? "rule" : "history"}
                      </Badge>
                    ) : null}
                    {e.isRecurring ? <Badge className="ml-1.5">recurring</Badge> : null}
                  </Td>
                  <Td className="text-muted">{e.accountName ?? "—"}</Td>
                  <Td className="text-right whitespace-nowrap">
                    {e.kind === "REFUND" ? <Badge tone="positive" className="mr-1.5">refund</Badge> : null}
                    <Money amount={e.kind === "REFUND" ? `-${e.amount}` : e.amount} currency={e.currency} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
