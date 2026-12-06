import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { listPayments } from "@/modules/payments/service";
import { Money, formatDate } from "@/components/money";
import { Badge, Card, EmptyState, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export default async function PaymentsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const payments = await listPayments(ctx);
  const canRecord = ctx.permissions.has("payments.record");
  return (
    <>
      <PageHeader
        title="Payments"
        description="Money received from customers. Payments are never deleted; mistakes are voided with a reason."
        actions={canRecord ? <LinkButton href={`/w/${slug}/payments/new`}>Record payment</LinkButton> : null}
      />
      <Card>
        {payments.length === 0 ? (
          <EmptyState title="No payments yet" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Customer</Th>
                <Th>Method</Th>
                <Th className="text-right">Amount</Th>
                <Th className="text-right">Allocated</Th>
                <Th className="text-right">Unapplied</Th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} className={`hover:bg-canvas ${p.status === "VOIDED" ? "text-faint" : ""}`}>
                  <Td>
                    <Link href={`/w/${slug}/payments/${p.id}`} className="font-medium hover:underline">
                      {formatDate(p.paymentDate)}
                    </Link>
                    {p.status === "VOIDED" ? <Badge className="ml-2">Voided</Badge> : null}
                  </Td>
                  <Td>{p.customerName}</Td>
                  <Td className="capitalize">{p.method.replace("_", " ").toLowerCase()}</Td>
                  <Td className="text-right">
                    <Money amount={p.amount} currency={p.currency} />
                  </Td>
                  <Td className="text-right">
                    <Money amount={p.allocated} currency={p.currency} />
                  </Td>
                  <Td className="text-right">
                    <Money amount={p.unapplied} currency={p.currency} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
