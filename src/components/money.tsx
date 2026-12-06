// Display helpers. Formatting only; values stay decimal strings.
import { DISPLAY_STATUS_LABEL, type InvoiceDisplayStatus } from "@/modules/invoicing/domain/status";
import { getCurrency } from "@/shared/currencies";
import { Badge } from "./ui/primitives";

export function formatAmount(amount: string, currency: string, locale = "en-US"): string {
  const minorUnits = getCurrency(currency).minorUnits;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "code",
      minimumFractionDigits: minorUnits,
      maximumFractionDigits: minorUnits,
    }).format(amount as unknown as number);
  } catch {
    return `${currency} ${amount}`;
  }
}

export function Money({ amount, currency, className }: { amount: string; currency: string; className?: string }) {
  return <span className={`tabular ${className ?? ""}`}>{formatAmount(amount, currency)}</span>;
}

const STATUS_TONE: Record<InvoiceDisplayStatus, "neutral" | "positive" | "warning" | "danger" | "info"> = {
  DRAFT: "neutral",
  VOID: "neutral",
  PAID: "positive",
  OVERDUE: "danger",
  PARTIALLY_PAID: "info",
  PENDING: "warning",
};

export function InvoiceStatusBadge({ status, partiallyPaid }: { status: InvoiceDisplayStatus; partiallyPaid?: boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge tone={STATUS_TONE[status]}>{DISPLAY_STATUS_LABEL[status]}</Badge>
      {status === "OVERDUE" && partiallyPaid ? <Badge tone="info">Partially paid</Badge> : null}
    </span>
  );
}

export function formatDate(value: string, locale = "en-US"): string {
  const date = new Date(`${value}T00:00:00Z`);
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}
