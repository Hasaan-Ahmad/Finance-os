"use client";
// Record a payment with allocations (PAYMENT-001). Balances are re-validated
// server-side inside a locked transaction; this form only assists.
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Decimal } from "@/shared/money";
import { CURRENCIES, getCurrency } from "@/shared/currencies";
import { formatAmount, formatDate } from "@/components/money";
import { Button, Card, Input, Label, Notice, Select, Textarea } from "@/components/ui/primitives";
import { loadOpenInvoicesAction, recordPaymentAction } from "../_actions/payments";

type OpenInvoice = { id: string; number: string; currency: string; dueDate: string; total: string; balance: string };

const METHODS = [
  ["BANK_TRANSFER", "Bank transfer"],
  ["CASH", "Cash"],
  ["CARD", "Card"],
  ["CHEQUE", "Cheque"],
  ["ONLINE", "Online"],
  ["OTHER", "Other"],
] as const;

function safeDecimal(value: string): Decimal | null {
  try {
    return value.trim() ? new Decimal(value.replace(/,/g, "")) : null;
  } catch {
    return null;
  }
}

export function PaymentForm({
  slug,
  customers,
  initialCustomerId,
  initialInvoiceId,
  defaultCurrency,
  today,
}: {
  slug: string;
  customers: { id: string; displayName: string; defaultCurrency: string | null }[];
  initialCustomerId?: string;
  initialInvoiceId?: string;
  defaultCurrency: string;
  today: string;
}) {
  const idempotencyKey = useRef(crypto.randomUUID()); // one key per form instance (INV-17)
  const [customerId, setCustomerId] = useState(initialCustomerId ?? "");
  const [currency, setCurrency] = useState(
    customers.find((c) => c.id === initialCustomerId)?.defaultCurrency ?? defaultCurrency,
  );
  const [amount, setAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [method, setMethod] = useState("BANK_TRANSFER");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [invoices, setInvoices] = useState<OpenInvoice[]>([]);
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [error, setError] = useState<{ message: string; code: string } | null>(null);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [allowFutureDate, setAllowFutureDate] = useState(false);
  const [pending, startTransition] = useTransition();
  const minorUnits = getCurrency(currency).minorUnits;

  useEffect(() => {
    if (!customerId) {
      setInvoices([]);
      return;
    }
    let cancelled = false;
    loadOpenInvoicesAction(slug, customerId, currency).then((rows) => {
      if (cancelled) return;
      setInvoices(rows);
      setAllocations((prev) => {
        const next: Record<string, string> = {};
        for (const inv of rows) if (prev[inv.id]) next[inv.id] = prev[inv.id]!;
        const preselected = rows.find((r) => r.id === initialInvoiceId);
        if (preselected && Object.keys(next).length === 0) {
          next[preselected.id] = preselected.balance;
          setAmount((a) => a || preselected.balance);
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [slug, customerId, currency, initialInvoiceId]);

  const totals = useMemo(() => {
    const paymentAmount = safeDecimal(amount);
    const allocated = Object.values(allocations).reduce((acc, v) => acc.plus(safeDecimal(v) ?? 0), new Decimal(0));
    return {
      allocated,
      unapplied: paymentAmount ? paymentAmount.minus(allocated) : null,
      over: paymentAmount ? allocated.gt(paymentAmount) : false,
    };
  }, [amount, allocations]);

  function distribute() {
    let remaining = safeDecimal(amount) ?? new Decimal(0);
    const next: Record<string, string> = {};
    for (const inv of invoices) {
      if (remaining.lte(0)) break;
      const take = Decimal.min(remaining, new Decimal(inv.balance));
      next[inv.id] = take.toFixed(minorUnits);
      remaining = remaining.minus(take);
    }
    setAllocations(next);
  }

  function submit() {
    setError(null);
    const payload = {
      customerId,
      amount: amount.replace(/,/g, ""),
      currency,
      paymentDate,
      method,
      reference,
      notes,
      idempotencyKey: idempotencyKey.current,
      confirmDuplicate,
      allowFutureDate,
      allocations: Object.entries(allocations)
        .filter(([, v]) => safeDecimal(v)?.gt(0))
        .map(([invoiceId, v]) => ({ invoiceId, amount: v.replace(/,/g, "") })),
    };
    startTransition(async () => {
      const result = await recordPaymentAction(slug, payload);
      if (result && !result.ok) setError({ message: result.error, code: result.code });
    });
  }

  return (
    <div className="space-y-5">
      {error ? <Notice tone="danger">{error.message}</Notice> : null}
      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor="customer">Customer</Label>
          <Select
            id="customer"
            className="mt-1.5"
            value={customerId}
            onChange={(e) => {
              setCustomerId(e.target.value);
              const c = customers.find((x) => x.id === e.target.value);
              if (c?.defaultCurrency) setCurrency(c.defaultCurrency);
              setAllocations({});
            }}
          >
            <option value="">Choose a customer…</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="amount">Amount received</Label>
          <Input id="amount" inputMode="decimal" className="tabular mt-1.5" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="currency">Currency</Label>
          <Select
            id="currency"
            className="mt-1.5"
            value={currency}
            onChange={(e) => {
              setCurrency(e.target.value);
              setAllocations({});
            }}
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="date">Payment date</Label>
          <Input id="date" type="date" className="mt-1.5" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="method">Method</Label>
          <Select id="method" className="mt-1.5" value={method} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="reference">Reference</Label>
          <Input id="reference" className="mt-1.5" value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="notes">Notes</Label>
          <Textarea id="notes" className="mt-1.5" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Apply to invoices ({currency})</h2>
          <Button size="sm" variant="secondary" onClick={distribute} disabled={!invoices.length || !safeDecimal(amount)}>
            Distribute oldest first
          </Button>
        </div>
        {!customerId ? (
          <p className="text-sm text-muted">Choose a customer to see their open invoices.</p>
        ) : invoices.length === 0 ? (
          <p className="text-sm text-muted">No open {currency} invoices for this customer. The payment will be recorded as unapplied credit.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1 font-medium">Invoice</th>
                <th className="py-1 font-medium">Due</th>
                <th className="py-1 text-right font-medium">Balance</th>
                <th className="py-1 text-right font-medium">Apply</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id} className="border-t border-line">
                  <td className="py-2 font-medium">{inv.number}</td>
                  <td className="py-2">{formatDate(inv.dueDate)}</td>
                  <td className="tabular py-2 text-right">{formatAmount(inv.balance, inv.currency)}</td>
                  <td className="py-2 text-right">
                    <Input
                      aria-label={`Amount applied to ${inv.number}`}
                      inputMode="decimal"
                      className="tabular ml-auto w-32 text-right"
                      value={allocations[inv.id] ?? ""}
                      onChange={(e) => setAllocations((a) => ({ ...a, [inv.id]: e.target.value }))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="tabular mt-4 flex flex-wrap justify-end gap-6 text-sm">
          <span>
            Allocated: <strong>{formatAmount(totals.allocated.toFixed(minorUnits), currency)}</strong>
          </span>
          <span className={totals.over ? "text-danger" : undefined}>
            Unapplied credit: <strong>{totals.unapplied ? formatAmount(totals.unapplied.toFixed(minorUnits), currency) : "—"}</strong>
          </span>
        </div>
        {totals.over ? <p className="mt-2 text-right text-xs text-danger">Allocations exceed the payment amount.</p> : null}
      </Card>

      {error?.code === "POSSIBLE_DUPLICATE" ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={confirmDuplicate} onChange={(e) => setConfirmDuplicate(e.target.checked)} /> This is not a
          duplicate, record it anyway
        </label>
      ) : null}
      {error?.code === "FUTURE_DATE" ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={allowFutureDate} onChange={(e) => setAllowFutureDate(e.target.checked)} /> The future date is
          intentional
        </label>
      ) : null}
      <Button onClick={submit} disabled={pending || !customerId || !safeDecimal(amount) || totals.over}>
        {pending ? "Recording…" : "Record payment"}
      </Button>
    </div>
  );
}
