import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { listInvoices } from "@/modules/invoicing/service";
import { DISPLAY_STATUS_LABEL, type InvoiceDisplayStatus } from "@/modules/invoicing/domain/status";
import { InvoiceStatusBadge, Money, formatDate } from "@/components/money";
import { Card, EmptyState, Input, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

const STATUSES = Object.keys(DISPLAY_STATUS_LABEL) as InvoiceDisplayStatus[];

export default async function InvoicesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ status?: string; q?: string; cursor?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const ctx = await requireWorkspace(slug);
  const status = STATUSES.includes(sp.status as InvoiceDisplayStatus) ? (sp.status as InvoiceDisplayStatus) : undefined;
  const { items, nextCursor } = await listInvoices(ctx, { status, q: sp.q, cursor: sp.cursor });
  const canWrite = ctx.permissions.has("invoices.write_draft");
  const qs = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ status, q: sp.q, ...extra })) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "";
  };

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Statuses are derived from payments and due dates. A payment record alone never marks an invoice as paid."
        actions={canWrite ? <LinkButton href={`/w/${slug}/invoices/new`}>New invoice</LinkButton> : null}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1.5">
          <Link
            href={`/w/${slug}/invoices${qs({ status: undefined })}`}
            className={`rounded-full border px-3 py-1 text-xs ${!status ? "border-accent bg-accent-soft text-accent" : "border-line text-muted"}`}
          >
            All
          </Link>
          {STATUSES.map((s) => (
            <Link
              key={s}
              href={`/w/${slug}/invoices${qs({ status: s })}`}
              className={`rounded-full border px-3 py-1 text-xs ${status === s ? "border-accent bg-accent-soft text-accent" : "border-line text-muted"}`}
            >
              {DISPLAY_STATUS_LABEL[s]}
            </Link>
          ))}
        </nav>
        <form role="search" className="ml-auto flex gap-2">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <Input name="q" defaultValue={sp.q} placeholder="Number or customer" className="w-56" aria-label="Search invoices" />
        </form>
      </div>
      <Card>
        {items.length === 0 ? (
          <EmptyState
            title={status || sp.q ? "No matching invoices" : "No invoices yet"}
            action={canWrite && !status && !sp.q ? <LinkButton href={`/w/${slug}/invoices/new`}>Create your first invoice</LinkButton> : null}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Number</Th>
                <Th>Customer</Th>
                <Th>Date</Th>
                <Th>Due</Th>
                <Th>Status</Th>
                <Th className="text-right">Total</Th>
                <Th className="text-right">Balance</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((inv) => (
                <tr key={inv.id} className="hover:bg-canvas">
                  <Td>
                    <Link href={`/w/${slug}/invoices/${inv.id}`} className="font-medium hover:underline">
                      {inv.number ?? <span className="text-muted">Draft</span>}
                    </Link>
                  </Td>
                  <Td>{inv.customerName}</Td>
                  <Td className="whitespace-nowrap">{formatDate(inv.invoiceDate)}</Td>
                  <Td className="whitespace-nowrap">{formatDate(inv.dueDate)}</Td>
                  <Td>
                    <InvoiceStatusBadge status={inv.displayStatus} partiallyPaid={inv.partiallyPaid} />
                  </Td>
                  <Td className="text-right whitespace-nowrap">
                    <Money amount={inv.total} currency={inv.currency} />
                  </Td>
                  <Td className="text-right whitespace-nowrap">
                    <Money amount={inv.balanceDue} currency={inv.currency} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {nextCursor ? (
        <div className="mt-4 text-center">
          <LinkButton variant="secondary" href={`/w/${slug}/invoices${qs({ cursor: nextCursor })}`}>
            Load older invoices
          </LinkButton>
        </div>
      ) : null}
    </>
  );
}
