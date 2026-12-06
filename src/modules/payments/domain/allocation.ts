// Payment allocation rules (INV-13, INV-14). Pure: the application service
// calls this with freshly locked rows inside the transaction.
import { Decimal, hasValidPrecision, parseDecimal } from "@/shared/money";

export type AllocationRequest = { invoiceId: string; amount: string };

export type LockedInvoice = {
  id: string;
  number: string | null;
  status: "DRAFT" | "ISSUED" | "VOID";
  customerId: string;
  currency: string;
  total: string;
  /** Σ active allocations already applied to this invoice. */
  allocated: string;
};

export type PaymentContext = {
  amount: string;
  currency: string;
  customerId: string;
  minorUnits: number;
  /** Σ active allocations already applied from this payment (0 for a new payment). */
  alreadyAllocated: string;
};

export type AllocationIssue = { invoiceId: string | null; code: string; message: string };

export function validateAllocations(
  payment: PaymentContext,
  requests: readonly AllocationRequest[],
  invoices: ReadonlyMap<string, LockedInvoice>,
): AllocationIssue[] {
  const issues: AllocationIssue[] = [];
  const seen = new Set<string>();
  let requestedTotal = new Decimal(0);

  for (const request of requests) {
    let amount: Decimal;
    try {
      amount = parseDecimal(request.amount, "allocation amount");
    } catch (error) {
      issues.push({ invoiceId: request.invoiceId, code: "INVALID_AMOUNT", message: (error as Error).message });
      continue;
    }
    if (amount.lte(0)) {
      issues.push({ invoiceId: request.invoiceId, code: "INVALID_AMOUNT", message: "Allocation must be greater than zero" });
      continue;
    }
    if (!hasValidPrecision(amount, payment.minorUnits)) {
      issues.push({
        invoiceId: request.invoiceId,
        code: "INVALID_PRECISION",
        message: `Allocation has more than ${payment.minorUnits} decimal places`,
      });
      continue;
    }
    if (seen.has(request.invoiceId)) {
      issues.push({ invoiceId: request.invoiceId, code: "DUPLICATE_INVOICE", message: "Invoice listed more than once" });
      continue;
    }
    seen.add(request.invoiceId);

    const invoice = invoices.get(request.invoiceId);
    if (!invoice) {
      issues.push({ invoiceId: request.invoiceId, code: "INVOICE_NOT_FOUND", message: "Invoice not found" });
      continue;
    }
    if (invoice.status !== "ISSUED") {
      issues.push({ invoiceId: invoice.id, code: "INVOICE_NOT_ISSUED", message: `Invoice ${invoice.number ?? ""} is not open for payment` });
      continue;
    }
    if (invoice.customerId !== payment.customerId) {
      issues.push({ invoiceId: invoice.id, code: "CUSTOMER_MISMATCH", message: "Invoice belongs to a different customer" });
      continue;
    }
    if (invoice.currency !== payment.currency) {
      issues.push({
        invoiceId: invoice.id,
        code: "CURRENCY_MISMATCH",
        message: `Invoice is in ${invoice.currency}; payment is in ${payment.currency}`,
      });
      continue;
    }
    const balance = new Decimal(invoice.total).minus(invoice.allocated);
    if (amount.gt(balance)) {
      issues.push({
        invoiceId: invoice.id,
        code: "PAYMENT_OVER_ALLOCATION",
        message: `Allocation of ${amount.toFixed(payment.minorUnits)} exceeds the remaining balance of ${balance.toFixed(payment.minorUnits)}`,
      });
      continue;
    }
    requestedTotal = requestedTotal.plus(amount);
  }

  const available = new Decimal(payment.amount).minus(payment.alreadyAllocated);
  if (requestedTotal.gt(available)) {
    issues.push({
      invoiceId: null,
      code: "PAYMENT_EXCEEDED",
      message: `Allocations total ${requestedTotal.toFixed(payment.minorUnits)} but only ${available.toFixed(payment.minorUnits)} of the payment is unallocated`,
    });
  }
  return issues;
}
