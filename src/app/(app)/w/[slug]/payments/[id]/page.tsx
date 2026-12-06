import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { getPayment, openInvoicesForCustomer } from "@/modules/payments/service";
import { fromDbDate } from "@/shared/dates";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Money, formatDate } from "@/components/money";
import { Badge, Card, CardHeader, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { allocateCreditAction, reverseAllocationAction, voidPaymentAction } from "../../_actions/payments";

export const dynamic = "force-dynamic";

export default async function PaymentPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const ctx = await requireWorkspace(slug);
  const { payment, minorUnits, allocated, unapplied } = await getPayment(ctx, id);
  const recorded = payment.status === "RECORDED";
  const hasCredit = recorded && Number(unapplied) > 0;
  const openInvoices = hasCredit ? await openInvoicesForCustomer(ctx, payment.customerId, payment.currency) : [];
  const canVoid = ctx.permissions.has("payments.void");

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            Payment <Money amount={payment.amount.toFixed(minorUnits)} currency={payment.currency} />
            {!recorded ? <Badge tone="danger">Voided</Badge> : null}
          </span>
        }
        description={
          <>
            <Link href={`/w/${slug}/customers/${payment.customer.id}`} className="hover:underline">
              {payment.customer.displayName}
            </Link>{" "}
            · {formatDate(fromDbDate(payment.paymentDate))} · {payment.method.replace("_", " ").toLowerCase()}
            {payment.reference ? ` · Ref ${payment.reference}` : ""}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Allocations"
            description={
              <>
                Allocated <Money amount={allocated} currency={payment.currency} /> · Unapplied credit{" "}
                <Money amount={unapplied} currency={payment.currency} />
              </>
            }
          />
          {payment.allocations.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted">Not applied to any invoice.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Invoice</Th>
                  <Th>Applied</Th>
                  <Th className="text-right">Amount</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {payment.allocations.map((a) => (
                  <tr key={a.id}>
                    <Td>
                      <Link className="font-medium hover:underline" href={`/w/${slug}/invoices/${a.invoice.id}`}>
                        {a.invoice.number}
                      </Link>
                    </Td>
                    <Td className="text-muted">
                      {formatDate(a.createdAt.toISOString().slice(0, 10))}
                      {a.reversedAt ? <Badge className="ml-2">Reversed</Badge> : null}
                    </Td>
                    <Td className={`text-right ${a.reversedAt ? "text-faint line-through" : ""}`}>
                      <Money amount={a.amount.toFixed(minorUnits)} currency={payment.currency} />
                    </Td>
                    <Td className="text-right">
                      {!a.reversedAt && recorded && canVoid ? (
                        <ActionForm action={reverseAllocationAction.bind(null, slug, id, a.id)}>
                          <SubmitButton size="sm" variant="ghost" pendingText="Reversing…">
                            Reverse
                          </SubmitButton>
                        </ActionForm>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {payment.notes ? <p className="px-5 py-4 text-sm whitespace-pre-wrap text-muted">{payment.notes}</p> : null}
        </Card>
        <div className="space-y-4">
          {hasCredit && ctx.permissions.has("payments.record") && openInvoices.length > 0 ? (
            <Card className="p-5">
              <ActionForm action={allocateCreditAction.bind(null, slug, id)} className="space-y-3">
                <p className="text-sm font-medium">Apply unapplied credit</p>
                <SelectField
                  name="invoiceId"
                  label="Invoice"
                  options={openInvoices.map((i) => ({ value: i.id, label: `${i.number} — balance ${i.balance}` }))}
                />
                <TextField name="amount" label={`Amount (${payment.currency})`} inputMode="decimal" defaultValue={unapplied} />
                <SubmitButton size="sm">Apply credit</SubmitButton>
              </ActionForm>
            </Card>
          ) : null}
          {recorded && canVoid ? (
            <Card className="p-5">
              <ActionForm action={voidPaymentAction.bind(null, slug, id)} className="space-y-3">
                <p className="text-sm font-medium">Void payment</p>
                <p className="text-xs text-muted">Use for bounced or mistaken payments. All its allocations are reversed. The record is kept.</p>
                <TextField name="reason" label="Reason" required minLength={3} />
                <SubmitButton variant="danger" size="sm" pendingText="Voiding…">
                  Void payment
                </SubmitButton>
              </ActionForm>
            </Card>
          ) : null}
          {!recorded ? (
            <Card className="p-5 text-sm">
              <p className="font-medium">Voided</p>
              <p className="mt-1 text-muted">Reason: {payment.voidReason}</p>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
