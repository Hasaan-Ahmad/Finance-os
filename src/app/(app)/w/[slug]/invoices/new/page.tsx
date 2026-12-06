import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { authorize } from "@/modules/workspace/context";
import { getDraftDefaults } from "@/modules/invoicing/service";
import { Notice, PageHeader } from "@/components/ui/primitives";
import { InvoiceEditor } from "../invoice-editor";
import { loadEditorData } from "../editor-data";

export const dynamic = "force-dynamic";

export default async function NewInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ customerId?: string }>;
}) {
  const { slug } = await params;
  const { customerId } = await searchParams;
  const ctx = await requireWorkspace(slug);
  authorize(ctx, "invoices.write_draft");
  const [defaults, data] = await Promise.all([getDraftDefaults(ctx), loadEditorData(ctx)]);
  const customer = data.customers.find((c) => c.id === customerId);

  return (
    <>
      <PageHeader title="New invoice" description="Saved as a draft. The invoice number is assigned when you issue it." />
      {!data.profileComplete ? (
        <div className="mb-4">
          <Notice tone="warning">
            Complete your <Link className="underline" href={`/w/${slug}/settings/profile`}>business profile</Link> (legal name) before issuing invoices.
          </Notice>
        </div>
      ) : null}
      <InvoiceEditor
        slug={slug}
        invoiceId={null}
        version={0}
        customers={data.customers}
        taxRates={data.taxRates}
        business={data.business}
        roundingMode={ctx.settings.roundingMode}
        canIssue={ctx.permissions.has("invoices.issue")}
        initial={{
          customerId: customer?.id ?? "",
          invoiceDate: defaults.invoiceDate,
          dueDate: defaults.dueDate,
          currency: customer?.defaultCurrency ?? defaults.currency,
          discountType: "NONE",
          discountValue: "0",
          notes: defaults.notes,
          terms: defaults.terms,
          paymentInstructions: defaults.paymentInstructions,
          internalNote: "",
          lines: [{ description: "", quantity: "1", unitPrice: "0", taxRateIds: [] }],
        }}
      />
    </>
  );
}
