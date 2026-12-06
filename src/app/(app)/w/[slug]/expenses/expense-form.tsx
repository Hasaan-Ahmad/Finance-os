"use client";
// Manual expense / refund entry with an explainable category suggestion (EXPENSE-001, CATEGORY-003).
import { useEffect, useRef, useState } from "react";
import type { ActionResult } from "@/platform/errors";
import { CURRENCIES } from "@/shared/currencies";
import { ActionForm, CheckboxField, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Button } from "@/components/ui/primitives";
import { suggestCategoryAction } from "../_actions/expenses";

export type ExpenseValues = {
  kind: "EXPENSE" | "REFUND";
  amount: string;
  currency: string;
  expenseDate: string;
  categoryId: string;
  financialAccountId: string;
  payee: string;
  description: string;
  paymentMethod: string;
  notes: string;
  isRecurring: boolean;
};

export function ExpenseForm({
  slug,
  action,
  values,
  categories,
  accounts,
  submitLabel,
}: {
  slug: string;
  action: (state: ActionResult<unknown> | null, formData: FormData) => Promise<ActionResult<unknown>>;
  values: ExpenseValues;
  categories: { id: string; name: string }[];
  accounts: { id: string; name: string }[];
  submitLabel: string;
}) {
  const idempotencyKey = useRef(crypto.randomUUID());
  const [payee, setPayee] = useState(values.payee);
  const [description, setDescription] = useState(values.description);
  const [categoryId, setCategoryId] = useState(values.categoryId);
  const [suggestion, setSuggestion] = useState<{ categoryId: string; reason: string } | null>(null);

  useEffect(() => {
    if (!payee && !description) {
      setSuggestion(null);
      return;
    }
    const timer = setTimeout(async () => {
      const result = await suggestCategoryAction(slug, payee, description);
      setSuggestion(result ? { categoryId: result.categoryId, reason: result.reason } : null);
    }, 350);
    return () => clearTimeout(timer);
  }, [slug, payee, description]);

  const suggestedName = suggestion ? categories.find((c) => c.id === suggestion.categoryId)?.name : undefined;

  return (
    <ActionForm action={action} className="space-y-4">
      <input type="hidden" name="idempotencyKey" value={idempotencyKey.current} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          name="kind"
          label="Type"
          defaultValue={values.kind}
          options={[
            { value: "EXPENSE", label: "Expense" },
            { value: "REFUND", label: "Refund (reduces spending)" },
          ]}
        />
        <TextField name="expenseDate" label="Date" type="date" defaultValue={values.expenseDate} />
        <TextField name="amount" label="Amount" inputMode="decimal" defaultValue={values.amount} required />
        <SelectField name="currency" label="Currency" defaultValue={values.currency} options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))} />
        <TextField name="payee" label="Payee / merchant" value={payee} onChange={(e) => setPayee(e.target.value)} />
        <TextField name="description" label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="sm:col-span-2">
          <SelectField
            name="categoryId"
            label="Category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
          />
          {suggestion && suggestedName ? (
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
              Suggested: <strong>{suggestedName}</strong> — {suggestion.reason}
              {suggestion.categoryId !== categoryId ? (
                <Button size="sm" variant="link" className="h-auto text-xs" onClick={() => setCategoryId(suggestion.categoryId)}>
                  Use suggestion
                </Button>
              ) : null}
            </p>
          ) : null}
        </div>
        <SelectField
          name="financialAccountId"
          label="Paid from account"
          defaultValue={values.financialAccountId}
          options={[{ value: "", label: "Not specified" }, ...accounts.map((a) => ({ value: a.id, label: a.name }))]}
        />
        <TextField name="paymentMethod" label="Payment method" defaultValue={values.paymentMethod} placeholder="e.g. card, transfer" />
        <TextAreaField name="notes" label="Notes" className="sm:col-span-2" defaultValue={values.notes} />
        <CheckboxField name="isRecurring" label="This is a recurring payment" defaultChecked={values.isRecurring} />
      </div>
      <SubmitButton>{submitLabel}</SubmitButton>
    </ActionForm>
  );
}
