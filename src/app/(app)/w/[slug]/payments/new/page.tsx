import { requireWorkspace } from "@/platform/auth/session";
import { authorize } from "@/modules/workspace/context";
import { listCustomers } from "@/modules/customers/service";
import { todayInTimeZone } from "@/shared/dates";
import { PageHeader } from "@/components/ui/primitives";
import { PaymentForm } from "../payment-form";

export const dynamic = "force-dynamic";

export default async function NewPaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ customerId?: string; invoiceId?: string }>;
}) {
  const { slug } = await params;
  const { customerId, invoiceId } = await searchParams;
  const ctx = await requireWorkspace(slug);
  authorize(ctx, "payments.record");
  const customers = await listCustomers(ctx, { take: 500 });
  return (
    <>
      <PageHeader title="Record payment" description="Payments can be split across invoices. Anything not applied stays as customer credit." />
      <PaymentForm
        slug={slug}
        customers={customers.map((c) => ({ id: c.id, displayName: c.displayName, defaultCurrency: c.defaultCurrency }))}
        initialCustomerId={customerId}
        initialInvoiceId={invoiceId}
        defaultCurrency={ctx.settings.defaultCurrency}
        today={todayInTimeZone(ctx.settings.timezone)}
      />
    </>
  );
}
