import { redirect } from "next/navigation";
import { requireWorkspace } from "@/platform/auth/session";
import { authorize } from "@/modules/workspace/context";
import { getInvoice } from "@/modules/invoicing/service";
import { fromDbDate } from "@/shared/dates";
import { PageHeader } from "@/components/ui/primitives";
import { InvoiceEditor } from "../../invoice-editor";
import { loadEditorData } from "../../editor-data";

export const dynamic = "force-dynamic";

export default async function EditInvoicePage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  authorize(ctx, "invoices.write_draft");
  const { invoice } = await getInvoice(ctx, id);
  if (invoice.status !== "DRAFT") redirect(`/w/${slug}/invoices/${id}`);
  const data = await loadEditorData(ctx, invoice.lines.flatMap((l) => l.taxes.map((t) => t.taxRateId)));

  return (
    <>
      <PageHeader title="Edit draft invoice" />
      <InvoiceEditor
        slug={slug}
        invoiceId={id}
        version={invoice.version}
        customers={data.customers}
        taxRates={data.taxRates}
        business={data.business}
        roundingMode={ctx.settings.roundingMode}
        canIssue={ctx.permissions.has("invoices.issue")}
        initial={{
          customerId: invoice.customerId,
          invoiceDate: fromDbDate(invoice.invoiceDate),
          dueDate: fromDbDate(invoice.dueDate),
          currency: invoice.currency,
          discountType: invoice.discountType,
          discountValue: invoice.discountValue.toString(),
          notes: invoice.notes ?? "",
          terms: invoice.terms ?? "",
          paymentInstructions: invoice.paymentInstructions ?? "",
          internalNote: invoice.internalNote ?? "",
          lines: invoice.lines.map((l) => ({
            description: l.description,
            quantity: l.quantity.toString(),
            unitPrice: l.unitPrice.toString(),
            taxRateIds: l.taxes.map((t) => t.taxRateId),
          })),
        }}
      />
    </>
  );
}
