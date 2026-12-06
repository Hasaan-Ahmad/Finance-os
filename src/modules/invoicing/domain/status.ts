// Derived invoice display status (Architecture.md §13.4, PRD §12.2).
// Never stored as the source of truth (INV-12).
import { Decimal } from "@/shared/money";

export type InvoiceLifecycleStatus = "DRAFT" | "ISSUED" | "VOID";

export type InvoiceDisplayStatus = "DRAFT" | "VOID" | "PAID" | "OVERDUE" | "PARTIALLY_PAID" | "PENDING";

export type DisplayStatusInput = {
  status: InvoiceLifecycleStatus;
  total: string;
  amountPaid: string;
  dueDate: string; // YYYY-MM-DD
  today: string; // YYYY-MM-DD in the workspace time zone
};

export type DisplayStatusResult = {
  status: InvoiceDisplayStatus;
  /** True when overdue but some payment was received. */
  partiallyPaid: boolean;
  balanceDue: string;
};

export function deriveDisplayStatus(input: DisplayStatusInput): DisplayStatusResult {
  const total = new Decimal(input.total);
  const paid = new Decimal(input.amountPaid);
  const balance = total.minus(paid);
  const balanceDue = balance.toFixed();

  if (input.status === "DRAFT") return { status: "DRAFT", partiallyPaid: false, balanceDue: input.total };
  if (input.status === "VOID") return { status: "VOID", partiallyPaid: false, balanceDue: "0" };

  if (balance.lte(0)) return { status: "PAID", partiallyPaid: false, balanceDue: "0" };
  // Not overdue ON the due date, only from the following day.
  if (input.dueDate < input.today) {
    return { status: "OVERDUE", partiallyPaid: paid.gt(0), balanceDue };
  }
  if (paid.gt(0)) return { status: "PARTIALLY_PAID", partiallyPaid: true, balanceDue };
  return { status: "PENDING", partiallyPaid: false, balanceDue };
}

export const DISPLAY_STATUS_LABEL: Record<InvoiceDisplayStatus, string> = {
  DRAFT: "Draft",
  VOID: "Void",
  PAID: "Paid",
  OVERDUE: "Overdue",
  PARTIALLY_PAID: "Partially paid",
  PENDING: "Pending",
};
