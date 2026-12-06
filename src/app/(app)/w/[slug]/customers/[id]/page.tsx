import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { getCustomer } from "@/modules/customers/service";
import { listInvoices } from "@/modules/invoicing/service";
import { listPayments } from "@/modules/payments/service";
import { CURRENCIES } from "@/shared/currencies";
import { ActionForm, SubmitButton } from "@/components/form";
import { InvoiceStatusBadge, Money, formatDate } from "@/components/money";
import { Badge, Button, Card, CardHeader, EmptyState, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { archiveCustomerAction, deleteCustomerAction, updateCustomerAction } from "../../_actions/customers";
import { CustomerForm } from "../customer-form";

export const dynamic = "force-dynamic";

export default async function CustomerPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  const customer = await getCustomer(ctx, id);
  const [{ items: invoices }, payments] = await Promise.all([
    listInvoices(ctx, { customerId: id, limit: 100 }),
    listPayments(ctx, { customerId: id }),
  ]);
  const canWrite = ctx.permissions.has("customers.write");
  const taxIds = customer.taxIdentifiers as { label: string; value: string }[];

  const credit = payments.filter((p) => p.status === "RECORDED" && Number(p.unapplied) > 0);

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {customer.displayName} {customer.archivedAt ? <Badge>Archived</Badge> : null}
          </span>
        }
        description={customer.companyName ?? undefined}
        actions={
          <>
            {ctx.permissions.has("invoices.write_draft") && !customer.archivedAt ? (
              <LinkButton href={`/w/${slug}/invoices/new?customerId=${id}`}>New invoice</LinkButton>
            ) : null}
            {ctx.permissions.has("payments.record") ? (
              <LinkButton variant="secondary" href={`/w/${slug}/payments/new?customerId=${id}`}>
                Record payment
              </LinkButton>
            ) : null}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Invoices" />
            {invoices.length === 0 ? (
              <EmptyState title="No invoices for this customer yet" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Number</Th>
                    <Th>Date</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Total</Th>
                    <Th className="text-right">Balance</Th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <Td>
                        <Link className="font-medium hover:underline" href={`/w/${slug}/invoices/${inv.id}`}>
                          {inv.number ?? "Draft"}
                        </Link>
                      </Td>
                      <Td>{formatDate(inv.invoiceDate)}</Td>
                      <Td>
                        <InvoiceStatusBadge status={inv.displayStatus} partiallyPaid={inv.partiallyPaid} />
                      </Td>
                      <Td className="text-right">
                        <Money amount={inv.total} currency={inv.currency} />
                      </Td>
                      <Td className="text-right">
                        <Money amount={inv.balanceDue} currency={inv.currency} />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          {credit.length > 0 ? (
            <Card className="p-5 text-sm">
              <p className="font-medium">Unapplied credit</p>
              <ul className="mt-2 space-y-1">
                {credit.map((p) => (
                  <li key={p.id}>
                    <Link href={`/w/${slug}/payments/${p.id}`} className="hover:underline">
                      Payment of {formatDate(p.paymentDate)}
                    </Link>
                    : <Money amount={p.unapplied} currency={p.currency} /> available to allocate
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Details" />
            <div className="p-5">
              <CustomerForm
                action={updateCustomerAction.bind(null, slug, id, customer.version)}
                values={{ ...customer, taxId: taxIds[0]?.value ?? null }}
                currencies={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))}
                submitLabel="Save changes"
                disabled={!canWrite}
              />
            </div>
          </Card>
        </div>
        <div className="space-y-4">
          {canWrite ? (
            <Card className="space-y-3 p-5 text-sm">
              <p className="font-medium">Manage</p>
              <form action={archiveCustomerAction.bind(null, slug, id, !customer.archivedAt)}>
                <Button type="submit" variant="secondary" size="sm">
                  {customer.archivedAt ? "Restore customer" : "Archive customer"}
                </Button>
              </form>
              <p className="text-xs text-muted">Archived customers stay on existing invoices but are hidden for new ones.</p>
              {ctx.permissions.has("customers.delete") ? (
                <ActionForm action={deleteCustomerAction.bind(null, slug, id)}>
                  <SubmitButton variant="danger" size="sm" pendingText="Deleting…">
                    Delete permanently
                  </SubmitButton>
                  <p className="mt-2 text-xs text-muted">Only possible when the customer has no invoices or payments.</p>
                </ActionForm>
              ) : null}
            </Card>
          ) : null}
          <Card className="p-5 text-xs text-muted">Customer since {formatDate(customer.createdAt.toISOString().slice(0, 10))}</Card>
        </div>
      </div>
    </>
  );
}
