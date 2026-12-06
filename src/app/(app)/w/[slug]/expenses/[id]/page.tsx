import { requireWorkspace } from "@/platform/auth/session";
import { authorize } from "@/modules/workspace/context";
import { getExpense, listAccounts, listCategories } from "@/modules/expenses/service";
import { getCurrency } from "@/shared/currencies";
import { fromDbDate } from "@/shared/dates";
import { Button, Card, PageHeader } from "@/components/ui/primitives";
import { deleteExpenseAction, updateExpenseAction } from "../../_actions/expenses";
import { ExpenseForm } from "../expense-form";

export const dynamic = "force-dynamic";

export default async function EditExpensePage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  authorize(ctx, "expenses.write");
  const [expense, categories, accounts] = await Promise.all([getExpense(ctx, id), listCategories(ctx, { includeArchived: true }), listAccounts(ctx)]);
  return (
    <>
      <PageHeader
        title={expense.kind === "REFUND" ? "Edit refund" : "Edit expense"}
        description={expense.categoryReason ? `Category set by ${expense.categorySource.toLowerCase()}: ${expense.categoryReason}` : undefined}
        actions={
          <form action={deleteExpenseAction.bind(null, slug, id, !expense.deletedAt)}>
            <Button type="submit" variant={expense.deletedAt ? "secondary" : "ghost"} className={expense.deletedAt ? "" : "text-danger"}>
              {expense.deletedAt ? "Restore" : "Delete"}
            </Button>
          </form>
        }
      />
      <Card className="p-6">
        <ExpenseForm
          slug={slug}
          action={updateExpenseAction.bind(null, slug, id, expense.version)}
          submitLabel="Save changes"
          categories={categories.filter((c) => !c.archivedAt || c.id === expense.categoryId).map((c) => ({ id: c.id, name: c.name }))}
          accounts={accounts.map((a) => ({ id: a.id, name: a.name }))}
          values={{
            kind: expense.kind,
            amount: expense.amount.toFixed(getCurrency(expense.currency).minorUnits),
            currency: expense.currency,
            expenseDate: fromDbDate(expense.expenseDate),
            categoryId: expense.categoryId,
            financialAccountId: expense.financialAccountId ?? "",
            payee: expense.payee ?? "",
            description: expense.description ?? "",
            paymentMethod: expense.paymentMethod ?? "",
            notes: expense.notes ?? "",
            isRecurring: expense.isRecurring,
          }}
        />
      </Card>
    </>
  );
}
