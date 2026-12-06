import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { getInvoice } from "@/modules/invoicing/service";
import { getInvoiceDocument } from "@/modules/invoicing/document-service";
import { fromDbDate } from "@/shared/dates";
import { ActionForm, SubmitButton, TextField } from "@/components/form";
import { InvoiceDocumentView } from "@/components/invoice-document";
import { InvoiceStatusBadge, Money, formatDate } from "@/components/money";
import { Card, CardHeader, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { deleteDraftAction, issueInvoiceAction, updateDueDateAction, voidInvoiceAction } from "../../_actions/invoices";

export const dynamic = "force-dynamic";

export default async function InvoicePage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  const detail = await getInvoice(ctx, id);
  const doc = await getInvoiceDocument(ctx, id);
  const { invoice } = detail;
  const can = (p: Parameters<typeof ctx.permissions.has>[0]) => ctx.permissions.has(p);
  const activeAllocations = invoice.allocations.filter((a) => !a.reversedAt);

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {invoice.number ?? "Draft invoice"}
            <InvoiceStatusBadge status={detail.displayStatus} partiallyPaid={detail.partiallyPaid} />
          </span>
        }
        description={
          <>
            <Link href={`/w/${slug}/customers/${invoice.customerId}`} className="hover:underline">
              {invoice.customer.displayName}
            </Link>{" "}
            · Total <Money amount={doc.total} currency={invoice.currency} />
            {invoice.status === "ISSUED" ? (
              <>
                {" "}
                · Balance due <Money amount={detail.balanceDue} currency={invoice.currency} />
              </>
            ) : null}
          </>
        }
        actions={
          <>
            <LinkButton variant="secondary" href={`/w/${slug}/invoices/${id}/pdf`} prefetch={false}>
              Download PDF
            </LinkButton>
            {invoice.status === "DRAFT" && can("invoices.write_draft") ? (
              <LinkButton variant="secondary" href={`/w/${slug}/invoices/${id}/edit`}>
                Edit draft
              </LinkButton>
            ) : null}
            {invoice.status === "ISSUED" && detail.displayStatus !== "PAID" && can("payments.record") ? (
              <LinkButton href={`/w/${slug}/payments/new?customerId=${invoice.customerId}&invoiceId=${id}`}>Record payment</LinkButton>
            ) : null}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <InvoiceDocumentView doc={doc} />
        </div>
        <div className="space-y-4">
          {invoice.status === "DRAFT" ? (
            <Card className="space-y-4 p-5">
              {can("invoices.issue") ? (
                <ActionForm action={issueInvoiceAction.bind(null, slug, id, invoice.version)}>
                  <p className="mb-3 text-sm text-muted">
                    Issuing assigns the next number, freezes the content and makes the invoice collectable. This cannot be undone (only voided).
                  </p>
                  <SubmitButton pendingText="Issuing…">Issue invoice</SubmitButton>
                </ActionForm>
              ) : null}
              {can("invoices.write_draft") ? (
                <ActionForm action={deleteDraftAction.bind(null, slug, id)}>
                  <SubmitButton variant="ghost" size="sm" pendingText="Deleting…" className="text-danger">
                    Delete draft
                  </SubmitButton>
                </ActionForm>
              ) : null}
            </Card>
          ) : null}

          {invoice.status === "ISSUED" ? (
            <Card>
              <CardHeader title="Payments" description={`${activeAllocations.length} active allocation(s)`} />
              {invoice.allocations.length === 0 ? (
                <p className="px-5 py-4 text-sm text-muted">No payments yet.</p>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Date</Th>
                      <Th className="text-right">Amount</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoice.allocations.map((a) => (
                      <tr key={a.id} className={a.reversedAt ? "text-faint line-through" : undefined}>
                        <Td>
                          <Link className="hover:underline" href={`/w/${slug}/payments/${a.payment.id}`}>
                            {formatDate(fromDbDate(a.payment.paymentDate))}
                          </Link>
                          <span className="block text-xs text-muted">{a.payment.method.replace("_", " ").toLowerCase()}</span>
                        </Td>
                        <Td className="text-right">
                          <Money amount={a.amount.toFixed(detail.minorUnits)} currency={invoice.currency} />
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          ) : null}

          {invoice.status === "ISSUED" && can("invoices.edit_due_date") ? (
            <Card className="p-5">
              <ActionForm action={updateDueDateAction.bind(null, slug, id)} className="space-y-3">
                <TextField name="dueDate" label="Due date" type="date" defaultValue={fromDbDate(invoice.dueDate)} />
                <SubmitButton variant="secondary" size="sm">
                  Update due date
                </SubmitButton>
              </ActionForm>
            </Card>
          ) : null}

          {invoice.status === "ISSUED" && can("invoices.void") ? (
            <Card className="p-5">
              <ActionForm action={voidInvoiceAction.bind(null, slug, id)} className="space-y-3">
                <p className="text-sm font-medium">Void invoice</p>
                <p className="text-xs text-muted">
                  Use this to correct mistakes, then create a new invoice. The number is kept and never reused.
                  {activeAllocations.length > 0 ? " Reverse its payment allocations first." : ""}
                </p>
                <TextField name="reason" label="Reason" required minLength={3} maxLength={500} />
                <SubmitButton variant="danger" size="sm" pendingText="Voiding…" disabled={activeAllocations.length > 0}>
                  Void invoice
                </SubmitButton>
              </ActionForm>
            </Card>
          ) : null}

          {invoice.status === "VOID" ? (
            <Card className="p-5 text-sm">
              <p className="font-medium">Voided {invoice.voidedAt ? formatDate(invoice.voidedAt.toISOString().slice(0, 10)) : ""}</p>
              <p className="mt-1 text-muted">Reason: {invoice.voidReason}</p>
            </Card>
          ) : null}

          {invoice.internalNote ? (
            <Card className="p-5 text-sm">
              <p className="font-medium">Internal note</p>
              <p className="mt-1 whitespace-pre-wrap text-muted">{invoice.internalNote}</p>
            </Card>
          ) : null}
          {invoice.snapshotHash ? <p className="px-1 text-[11px] break-all text-faint">Snapshot SHA-256: {invoice.snapshotHash}</p> : null}
        </div>
      </div>
    </>
  );
}
