"use client";
// Invoice editor with live preview (INVOICE-001..004). The preview runs the
// same calc_v1 function as the server; the server recomputes and never trusts
// client totals (INV-04).
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, useTransition } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { calculateInvoice, type CalcResult } from "@/modules/invoicing/domain/calculate";
import { discountLabel, formatAddress, formatPercent, taxIdsOf, type InvoiceDocument } from "@/modules/invoicing/document";
import { CURRENCIES, getCurrency } from "@/shared/currencies";
import type { DraftInput } from "@/modules/invoicing/service";
import { InvoiceDocumentView } from "@/components/invoice-document";
import { formatAmount } from "@/components/money";
import { Button, Card, Input, Label, LinkButton, Notice, Select, Textarea } from "@/components/ui/primitives";
import { saveDraftAction } from "../_actions/invoices";

type Customer = {
  id: string;
  displayName: string;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  taxIdentifiers: unknown;
  defaultCurrency: string | null;
};
type TaxRate = { id: string; name: string; ratePercent: string };
type Business = {
  name: string;
  legalName: string | null;
  addressLines: string[];
  email: string | null;
  phone: string | null;
  website: string | null;
  taxIds: { label: string; value: string }[];
};

type FormValues = {
  customerId: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  discountType: "NONE" | "PERCENT" | "FIXED";
  discountValue: string;
  notes: string;
  terms: string;
  paymentInstructions: string;
  internalNote: string;
  lines: { description: string; quantity: string; unitPrice: string; taxRateIds: string[] }[];
};

export function InvoiceEditor({
  slug,
  invoiceId,
  version,
  customers,
  taxRates,
  business,
  roundingMode,
  initial,
  canIssue,
}: {
  slug: string;
  invoiceId: string | null;
  version: number;
  customers: Customer[];
  taxRates: TaxRate[];
  business: Business;
  roundingMode: "HALF_UP" | "HALF_EVEN";
  initial: FormValues;
  canIssue: boolean;
}) {
  const { control, register, handleSubmit, setValue } = useForm<FormValues>({ defaultValues: initial });
  const { fields, append, remove, move } = useFieldArray({ control, name: "lines" });
  const values = useWatch({ control }) as FormValues;
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<{ message: string; fields?: Record<string, string> } | null>(null);

  const minorUnits = getCurrency(values.currency || "USD").minorUnits;
  const rateById = useMemo(() => new Map(taxRates.map((t) => [t.id, t])), [taxRates]);

  // Live calculation with the shared calc_v1 function.
  const calc: { result: CalcResult | null; error: string | null } = useMemo(() => {
    try {
      const lines = (values.lines ?? []).filter((l) => l.description || l.quantity || l.unitPrice);
      if (lines.length === 0) return { result: null, error: null };
      return {
        result: calculateInvoice({
          minorUnits,
          roundingMode,
          discountType: values.discountType,
          discountValue: values.discountValue || "0",
          lines: lines.map((l) => ({
            quantity: (l.quantity || "0").replace(/,/g, ""),
            unitPrice: (l.unitPrice || "0").replace(/,/g, ""),
            taxRates: (l.taxRateIds ?? []).map((id) => rateById.get(id)).filter((r): r is TaxRate => !!r),
          })),
        }),
        error: null,
      };
    } catch (error) {
      return { result: null, error: (error as Error).message };
    }
  }, [values, minorUnits, roundingMode, rateById]);

  const customer = customers.find((c) => c.id === values.customerId);
  const preview: InvoiceDocument = {
    status: "DRAFT",
    number: null,
    invoiceDate: values.invoiceDate,
    dueDate: values.dueDate,
    currency: values.currency,
    business: { ...business, secondary: business.legalName !== business.name ? business.legalName : null },
    customer: customer
      ? {
          name: customer.displayName,
          secondary: customer.companyName,
          addressLines: formatAddress(customer),
          email: customer.email,
          phone: customer.phone,
          taxIds: taxIdsOf(customer.taxIdentifiers),
        }
      : { name: "Choose a customer", addressLines: [], taxIds: [] },
    lines: (values.lines ?? []).map((l, i) => ({
      description: l.description || "—",
      quantity: l.quantity || "0",
      unitPrice: l.unitPrice || "0",
      lineSubtotal: calc.result?.lines[i]?.lineSubtotal ?? "0",
      taxes: (l.taxRateIds ?? []).map((id) => rateById.get(id)).filter((r): r is TaxRate => !!r).map((r) => `${r.name} ${formatPercent(r.ratePercent)}`),
    })),
    subtotal: calc.result?.subtotal ?? "0",
    discountTotal: calc.result?.discountTotal ?? "0",
    discountLabel: discountLabel(values.discountType, values.discountValue || "0"),
    taxes: (calc.result?.taxes ?? []).map((t) => ({ label: `${t.name} ${formatPercent(t.ratePercent)}`, amount: t.taxAmount })),
    total: calc.result?.total ?? "0",
    amountPaid: null,
    balanceDue: null,
    asOf: null,
    notes: values.notes || null,
    terms: values.terms || null,
    paymentInstructions: values.paymentInstructions || null,
  };

  function submit(issue: boolean) {
    return handleSubmit((form) => {
      setServerError(null);
      const payload: DraftInput = {
        ...form,
        discountValue: form.discountType === "NONE" ? "0" : form.discountValue,
        lines: form.lines.map((l) => ({ ...l, taxRateIds: l.taxRateIds ?? [] })),
      };
      startTransition(async () => {
        const result = await saveDraftAction(slug, invoiceId, version, payload, issue);
        if (result && !result.ok) setServerError({ message: result.error, fields: result.fieldErrors });
      });
    });
  }

  const fieldError = (name: string) => serverError?.fields?.[name];

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <form className="space-y-5" onSubmit={(e) => e.preventDefault()} noValidate>
        {serverError ? <Notice tone="danger">{serverError.message}</Notice> : null}
        {calc.error ? <Notice tone="warning">{calc.error}</Notice> : null}

        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="customerId">Customer</Label>
            <div className="mt-1.5 flex gap-2">
              <Select
                id="customerId"
                {...register("customerId", {
                  onChange: (e) => {
                    const c = customers.find((x) => x.id === e.target.value);
                    if (c?.defaultCurrency && !invoiceId) setValue("currency", c.defaultCurrency);
                  },
                })}
                aria-invalid={!!fieldError("customerId")}
              >
                <option value="">Choose a customer…</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                    {c.companyName ? ` (${c.companyName})` : ""}
                  </option>
                ))}
              </Select>
              <LinkButton variant="secondary" href={`/w/${slug}/customers/new?returnTo=/w/${slug}/invoices/new`}>
                New
              </LinkButton>
            </div>
            {fieldError("customerId") ? <p className="mt-1 text-xs text-danger">{fieldError("customerId")}</p> : null}
          </div>
          <div>
            <Label htmlFor="invoiceDate">Invoice date</Label>
            <Input id="invoiceDate" type="date" className="mt-1.5" {...register("invoiceDate")} />
          </div>
          <div>
            <Label htmlFor="dueDate">Due date</Label>
            <Input id="dueDate" type="date" className="mt-1.5" {...register("dueDate")} aria-invalid={!!fieldError("dueDate")} />
            {fieldError("dueDate") ? <p className="mt-1 text-xs text-danger">{fieldError("dueDate")}</p> : null}
          </div>
          <div>
            <Label htmlFor="currency">Currency</Label>
            <Select id="currency" className="mt-1.5" {...register("currency")}>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </Select>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Line items</h2>
            <span className="text-xs text-faint">Prices exclude tax</span>
          </div>
          <ol className="space-y-4">
            {fields.map((field, index) => (
              <li key={field.id} className="rounded-md border border-line p-3">
                <div className="flex gap-2">
                  <Textarea
                    aria-label={`Line ${index + 1} description`}
                    placeholder="Description"
                    className="min-h-10 flex-1"
                    rows={1}
                    {...register(`lines.${index}.description` as const)}
                  />
                  <div className="flex flex-col gap-1">
                    <Button size="icon" variant="ghost" aria-label="Move line up" disabled={index === 0} onClick={() => move(index, index - 1)}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Move line down"
                      disabled={index === fields.length - 1}
                      onClick={() => move(index, index + 1)}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-[1fr_1fr_auto_auto] items-end gap-2">
                  <div>
                    <Label className="text-xs text-muted" htmlFor={`q-${field.id}`}>
                      Quantity
                    </Label>
                    <Input id={`q-${field.id}`} inputMode="decimal" className="tabular mt-1" {...register(`lines.${index}.quantity` as const)} />
                  </div>
                  <div>
                    <Label className="text-xs text-muted" htmlFor={`p-${field.id}`}>
                      Unit price
                    </Label>
                    <Input id={`p-${field.id}`} inputMode="decimal" className="tabular mt-1" {...register(`lines.${index}.unitPrice` as const)} />
                  </div>
                  <p className="tabular pb-2.5 text-right text-sm">
                    {formatAmount(calc.result?.lines[index]?.lineSubtotal ?? "0", values.currency || "USD")}
                  </p>
                  <Button size="icon" variant="ghost" aria-label={`Remove line ${index + 1}`} disabled={fields.length === 1} onClick={() => remove(index)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                {taxRates.length > 0 ? (
                  <fieldset className="mt-2 flex flex-wrap gap-3 text-xs">
                    <legend className="sr-only">Taxes for line {index + 1}</legend>
                    {taxRates.map((rate) => (
                      <label key={rate.id} className="flex items-center gap-1.5 text-muted">
                        <input type="checkbox" value={rate.id} {...register(`lines.${index}.taxRateIds` as const)} />
                        {rate.name} {formatPercent(rate.ratePercent)}
                      </label>
                    ))}
                  </fieldset>
                ) : null}
              </li>
            ))}
          </ol>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            disabled={fields.length >= 200}
            onClick={() => append({ description: "", quantity: "1", unitPrice: "0", taxRateIds: [] })}
          >
            <Plus className="h-4 w-4" /> Add line
          </Button>
        </Card>

        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <Label htmlFor="discountType">Discount</Label>
            <Select id="discountType" className="mt-1.5" {...register("discountType")}>
              <option value="NONE">No discount</option>
              <option value="PERCENT">Percentage</option>
              <option value="FIXED">Fixed amount</option>
            </Select>
          </div>
          {values.discountType !== "NONE" ? (
            <div>
              <Label htmlFor="discountValue">{values.discountType === "PERCENT" ? "Percent" : `Amount (${values.currency})`}</Label>
              <Input id="discountValue" inputMode="decimal" className="tabular mt-1.5" {...register("discountValue")} />
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <Label htmlFor="paymentInstructions">Payment instructions</Label>
            <Textarea id="paymentInstructions" className="mt-1.5" {...register("paymentInstructions")} />
          </div>
          <div>
            <Label htmlFor="terms">Terms</Label>
            <Textarea id="terms" className="mt-1.5" {...register("terms")} />
          </div>
          <div>
            <Label htmlFor="notes">Notes (printed)</Label>
            <Textarea id="notes" className="mt-1.5" {...register("notes")} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="internalNote">Internal note (never printed)</Label>
            <Textarea id="internalNote" className="mt-1.5" {...register("internalNote")} />
          </div>
        </Card>

        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={submit(false)} disabled={pending} variant="secondary">
            {pending ? "Saving…" : "Save draft"}
          </Button>
          {canIssue ? (
            <Button onClick={submit(true)} disabled={pending || !!calc.error}>
              Save & issue
            </Button>
          ) : null}
          <p className="text-xs text-muted">
            Issuing assigns the next invoice number and locks the invoice. Total:{" "}
            <strong className="tabular">{formatAmount(calc.result?.total ?? "0", values.currency || "USD")}</strong>
          </p>
        </div>
      </form>
      <div className="xl:sticky xl:top-6 xl:self-start">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-faint">Live preview</p>
        <InvoiceDocumentView doc={preview} />
      </div>
    </div>
  );
}
