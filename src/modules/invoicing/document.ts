// Invoice document model shared by the live preview, the detail page and the PDF.
// Issued invoices render ONLY from their immutable snapshot (INV-07).
// Isomorphic: no server-only imports.

export type PartyBlock = {
  name: string;
  secondary?: string | null;
  addressLines: string[];
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  taxIds: { label: string; value: string }[];
};

export type InvoiceDocument = {
  status: "DRAFT" | "ISSUED" | "VOID";
  number: string | null;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  business: PartyBlock;
  customer: PartyBlock;
  lines: { description: string; quantity: string; unitPrice: string; lineSubtotal: string; taxes: string[] }[];
  subtotal: string;
  discountTotal: string;
  discountLabel: string | null;
  taxes: { label: string; amount: string }[];
  total: string;
  amountPaid: string | null;
  balanceDue: string | null;
  asOf: string | null;
  notes: string | null;
  terms: string | null;
  paymentInstructions: string | null;
};

type AddressLike = {
  addressLines?: (string | null)[];
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
};

export function formatAddress(a: AddressLike): string[] {
  const lines = (a.addressLines ?? [a.addressLine1, a.addressLine2]).filter((l): l is string => !!l);
  const locality = [a.postalCode, a.city, a.region].filter(Boolean).join(" ");
  if (locality) lines.push(locality);
  if (a.country) lines.push(a.country);
  return lines;
}

export function taxIdsOf(value: unknown): { label: string; value: string }[] {
  return Array.isArray(value)
    ? value.filter((t): t is { label: string; value: string } => typeof t?.label === "string" && typeof t?.value === "string")
    : [];
}

export function discountLabel(type: string, value: string): string | null {
  if (type === "PERCENT") return `Discount (${Number(value).toString()}%)`;
  if (type === "FIXED") return "Discount";
  return null;
}

export function formatPercent(ratePercent: string): string {
  return `${Number(ratePercent).toString()}%`;
}

/** Shape of the snapshot written by issueInvoice(). */
export type InvoiceSnapshot = {
  number: string;
  invoiceDate: string;
  dueDate: string;
  currency: { code: string; minorUnits: number };
  business: AddressLike & {
    legalName: string | null;
    displayName: string | null;
    email: string | null;
    phone: string | null;
    website: string | null;
    taxIdentifiers: unknown;
  };
  customer: AddressLike & {
    displayName: string;
    companyName: string | null;
    email: string | null;
    phone: string | null;
    taxIdentifiers: unknown;
  };
  lines: {
    description: string;
    quantity: string;
    unitPrice: string;
    lineSubtotal: string;
    taxes: { name: string; ratePercent: string }[];
  }[];
  discount: { type: string; value: string };
  taxes: { name: string; ratePercent: string; taxAmount: string }[];
  totals: { subtotal: string; discountTotal: string; taxTotal: string; total: string };
  notes: string | null;
  terms: string | null;
  paymentInstructions: string | null;
};

export function documentFromSnapshot(
  snapshot: InvoiceSnapshot,
  status: "ISSUED" | "VOID",
  dueDate: string,
  payment: { amountPaid: string; balanceDue: string; asOf: string },
): InvoiceDocument {
  return {
    status,
    number: snapshot.number,
    invoiceDate: snapshot.invoiceDate,
    // Due date may legitimately be edited after issue (INVOICE-006).
    dueDate,
    currency: snapshot.currency.code,
    business: {
      name: snapshot.business.displayName || snapshot.business.legalName || "",
      secondary: snapshot.business.displayName && snapshot.business.legalName !== snapshot.business.displayName ? snapshot.business.legalName : null,
      addressLines: formatAddress(snapshot.business),
      email: snapshot.business.email,
      phone: snapshot.business.phone,
      website: snapshot.business.website,
      taxIds: taxIdsOf(snapshot.business.taxIdentifiers),
    },
    customer: {
      name: snapshot.customer.displayName,
      secondary: snapshot.customer.companyName,
      addressLines: formatAddress(snapshot.customer),
      email: snapshot.customer.email,
      phone: snapshot.customer.phone,
      taxIds: taxIdsOf(snapshot.customer.taxIdentifiers),
    },
    lines: snapshot.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      lineSubtotal: l.lineSubtotal,
      taxes: l.taxes.map((t) => `${t.name} ${formatPercent(t.ratePercent)}`),
    })),
    subtotal: snapshot.totals.subtotal,
    discountTotal: snapshot.totals.discountTotal,
    discountLabel: discountLabel(snapshot.discount.type, snapshot.discount.value),
    taxes: snapshot.taxes.map((t) => ({ label: `${t.name} ${formatPercent(t.ratePercent)}`, amount: t.taxAmount })),
    total: snapshot.totals.total,
    amountPaid: status === "ISSUED" ? payment.amountPaid : null,
    balanceDue: status === "ISSUED" ? payment.balanceDue : null,
    asOf: payment.asOf,
    notes: snapshot.notes,
    terms: snapshot.terms,
    paymentInstructions: snapshot.paymentInstructions,
  };
}
