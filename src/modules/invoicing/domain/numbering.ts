// Invoice number formatting (Architecture.md §13.3).
// Assignment happens transactionally in the issue use case; this module is pure.
import { yearOf } from "@/shared/dates";

export type NumberSeriesFormat = {
  prefix: string;
  separator: string; // "-", "/", or ""
  includeYear: boolean;
  padding: number; // minimum digits, 1..8
};

export const PREFIX_PATTERN = /^[A-Za-z0-9]{1,10}$/;
export const ALLOWED_SEPARATORS = ["-", "/", ""] as const;

/** The counter period for an invoice: the year of its invoice date, or 0 when the series has no year. */
export function periodYearFor(series: Pick<NumberSeriesFormat, "includeYear">, invoiceDate: string): number {
  return series.includeYear ? yearOf(invoiceDate) : 0;
}

/** e.g. INV-2026-001. The sequence grows past the padding width instead of wrapping. */
export function formatInvoiceNumber(series: NumberSeriesFormat, periodYear: number, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error("Sequence must be a positive integer");
  }
  const seq = String(sequence).padStart(series.padding, "0");
  const parts = series.includeYear ? [series.prefix, String(periodYear), seq] : [series.prefix, seq];
  return parts.join(series.separator);
}

export function validateSeriesFormat(series: NumberSeriesFormat): string | null {
  if (!PREFIX_PATTERN.test(series.prefix)) return "Prefix must be 1–10 letters or digits";
  if (!(ALLOWED_SEPARATORS as readonly string[]).includes(series.separator)) return "Separator must be -, / or none";
  if (!Number.isInteger(series.padding) || series.padding < 1 || series.padding > 8) {
    return "Padding must be between 1 and 8";
  }
  return null;
}
