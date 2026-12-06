// Builds the InvoiceDocument for any invoice (draft: live data; issued/void: snapshot).
import { prisma } from "@/platform/db";
import { fromDbDate, todayInTimeZone } from "@/shared/dates";
import type { WorkspaceContext } from "@/modules/workspace/context";
import {
  discountLabel,
  documentFromSnapshot,
  formatAddress,
  formatPercent,
  taxIdsOf,
  type InvoiceDocument,
  type InvoiceSnapshot,
} from "./document";
import { getInvoice } from "./service";

export async function getInvoiceDocument(ctx: WorkspaceContext, id: string): Promise<InvoiceDocument> {
  const detail = await getInvoice(ctx, id);
  const { invoice, minorUnits } = detail;
  const asOf = todayInTimeZone(ctx.settings.timezone);
  if (invoice.status !== "DRAFT" && invoice.snapshot) {
    return documentFromSnapshot(invoice.snapshot as unknown as InvoiceSnapshot, invoice.status, fromDbDate(invoice.dueDate), {
      amountPaid: detail.amountPaid,
      balanceDue: detail.balanceDue,
      asOf,
    });
  }
  const profile = await prisma.businessProfile.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
  const fixed = (v: { toFixed: (n: number) => string }) => v.toFixed(minorUnits);
  return {
    status: "DRAFT",
    number: null,
    invoiceDate: fromDbDate(invoice.invoiceDate),
    dueDate: fromDbDate(invoice.dueDate),
    currency: invoice.currency,
    business: {
      name: profile.displayName || profile.legalName || ctx.name,
      secondary: profile.displayName && profile.legalName !== profile.displayName ? profile.legalName : null,
      addressLines: formatAddress(profile),
      email: profile.email,
      phone: profile.phone,
      website: profile.website,
      taxIds: taxIdsOf(profile.taxIdentifiers),
    },
    customer: {
      name: invoice.customer.displayName,
      secondary: invoice.customer.companyName,
      addressLines: formatAddress(invoice.customer),
      email: invoice.customer.email,
      phone: invoice.customer.phone,
      taxIds: taxIdsOf(invoice.customer.taxIdentifiers),
    },
    lines: invoice.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      lineSubtotal: fixed(l.lineSubtotal),
      taxes: l.taxes.map((t) => `${t.taxName} ${formatPercent(t.ratePercent.toString())}`),
    })),
    subtotal: fixed(invoice.subtotal),
    discountTotal: fixed(invoice.discountTotal),
    discountLabel: discountLabel(invoice.discountType, invoice.discountValue.toString()),
    taxes: invoice.taxTotals.map((t) => ({ label: `${t.taxName} ${formatPercent(t.ratePercent.toString())}`, amount: fixed(t.taxAmount) })),
    total: fixed(invoice.total),
    amountPaid: null,
    balanceDue: null,
    asOf: null,
    notes: invoice.notes,
    terms: invoice.terms,
    paymentInstructions: invoice.paymentInstructions,
  };
}
