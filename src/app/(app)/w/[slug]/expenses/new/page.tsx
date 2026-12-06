import { requireWorkspace } from "@/platform/auth/session";
import { authorize } from "@/modules/workspace/context";
import { listAccounts, listCategories } from "@/modules/expenses/service";
import { todayInTimeZone } from "@/shared/dates";
import { Card, PageHeader } from "@/components/ui/primitives";
import { createExpenseAction } from "../../_actions/expenses";
import { ExpenseForm } from "../expense-form";

export const dynamic = "force-dynamic";

export default async function NewExpensePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  authorize(ctx, "expenses.write");
  const [categories, accounts] = await Promise.all([listCategories(ctx), listAccounts(ctx)]);
  const uncategorized = categories.find((c) => c.isSystem) ?? categories[0];
  return (
    <>
      <PageHeader title="Add expense" />
      <Card className="p-6">
        <ExpenseForm
          slug={slug}
          action={createExpenseAction.bind(null, slug)}
          submitLabel="Save expense"
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          accounts={accounts.filter((a) => !a.archivedAt).map((a) => ({ id: a.id, name: a.name }))}
          values={{
            kind: "EXPENSE",
            amount: "",
            currency: ctx.settings.defaultCurrency,
            expenseDate: todayInTimeZone(ctx.settings.timezone),
            categoryId: uncategorized?.id ?? "",
            financialAccountId: "",
            payee: "",
            description: "",
            paymentMethod: "",
            notes: "",
            isRecurring: false,
          }}
        />
      </Card>
    </>
  );
}
