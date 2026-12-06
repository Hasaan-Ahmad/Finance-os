import { requireWorkspace } from "@/platform/auth/session";
import { authorize } from "@/modules/workspace/context";
import { CURRENCIES } from "@/shared/currencies";
import { Card, PageHeader } from "@/components/ui/primitives";
import { createCustomerAction } from "../../_actions/customers";
import { CustomerForm } from "../customer-form";

export const dynamic = "force-dynamic";

export default async function NewCustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { slug } = await params;
  const { returnTo } = await searchParams;
  const ctx = await requireWorkspace(slug);
  authorize(ctx, "customers.write");
  return (
    <>
      <PageHeader title="New customer" />
      <Card className="p-6">
        <CustomerForm
          action={createCustomerAction.bind(null, slug)}
          currencies={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))}
          submitLabel="Create customer"
          returnTo={returnTo}
        />
      </Card>
    </>
  );
}
