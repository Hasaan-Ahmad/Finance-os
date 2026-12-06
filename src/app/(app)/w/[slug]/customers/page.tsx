import Link from "next/link";
import { requireWorkspace } from "@/platform/auth/session";
import { listCustomers } from "@/modules/customers/service";
import { Badge, Card, EmptyState, Input, LinkButton, PageHeader, Table, Td, Th } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export default async function CustomersPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string; archived?: string }>;
}) {
  const { slug } = await params;
  const { q, archived } = await searchParams;
  const ctx = await requireWorkspace(slug);
  const customers = await listCustomers(ctx, { q, archived: archived === "1" });
  const canWrite = ctx.permissions.has("customers.write");

  return (
    <>
      <PageHeader
        title="Customers"
        description="Reusable customer records. Issued invoices keep a snapshot of the details at the time of issue."
        actions={canWrite ? <LinkButton href={`/w/${slug}/customers/new`}>New customer</LinkButton> : null}
      />
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <Input name="q" defaultValue={q} placeholder="Search name, company or email" className="max-w-xs" aria-label="Search customers" />
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" name="archived" value="1" defaultChecked={archived === "1"} /> Show archived
        </label>
        <button className="text-sm text-accent hover:underline" type="submit">
          Apply
        </button>
      </form>
      <Card>
        {customers.length === 0 ? (
          <EmptyState
            title={q ? "No matching customers" : "No customers yet"}
            description="Add a customer once and reuse them on every invoice."
            action={canWrite && !q ? <LinkButton href={`/w/${slug}/customers/new`}>Add customer</LinkButton> : null}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Company</Th>
                <Th>Email</Th>
                <Th>Currency</Th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className="hover:bg-canvas">
                  <Td>
                    <Link href={`/w/${slug}/customers/${c.id}`} className="font-medium hover:underline">
                      {c.displayName}
                    </Link>
                    {c.archivedAt ? <Badge className="ml-2">Archived</Badge> : null}
                  </Td>
                  <Td className="text-muted">{c.companyName ?? "—"}</Td>
                  <Td className="text-muted">{c.email ?? "—"}</Td>
                  <Td className="text-muted">{c.defaultCurrency ?? "Default"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
