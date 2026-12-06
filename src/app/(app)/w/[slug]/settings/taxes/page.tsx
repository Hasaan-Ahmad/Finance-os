import { requireWorkspace } from "@/platform/auth/session";
import { listTaxRates } from "@/modules/settings/service";
import { ActionForm, SubmitButton, TextField } from "@/components/form";
import { Badge, Button, Card, CardHeader, EmptyState, Notice, Table, Td, Th } from "@/components/ui/primitives";
import { archiveTaxRateAction, createTaxRateAction } from "../../_actions/settings";

export const dynamic = "force-dynamic";

export default async function TaxesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const rates = await listTaxRates(ctx, { includeArchived: true });
  const canEdit = ctx.permissions.has("taxes.configure");
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title="Tax rates" description="Applied per invoice line; taxes are not compounded and prices exclude tax." />
        {rates.length === 0 ? (
          <EmptyState title="No tax rates" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th className="text-right">Rate</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rates.map((r) => (
                <tr key={r.id}>
                  <Td>
                    {r.name} {r.archivedAt ? <Badge className="ml-1">Archived</Badge> : null}
                    {r.description ? <span className="block text-xs text-muted">{r.description}</span> : null}
                  </Td>
                  <Td className="tabular text-right">{Number(r.ratePercent.toString())}%</Td>
                  <Td className="text-right">
                    {canEdit ? (
                      <form action={archiveTaxRateAction.bind(null, slug, r.id, !r.archivedAt)}>
                        <Button type="submit" size="sm" variant="ghost">
                          {r.archivedAt ? "Restore" : "Archive"}
                        </Button>
                      </form>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {canEdit ? (
        <Card className="space-y-4 p-5">
          <ActionForm action={createTaxRateAction.bind(null, slug)} className="space-y-3">
            <p className="font-medium">Add tax rate</p>
            <TextField name="name" label="Name" required placeholder="VAT" />
            <TextField name="ratePercent" label="Rate (%)" inputMode="decimal" required placeholder="17" />
            <TextField name="description" label="Description" />
            <SubmitButton>Add rate</SubmitButton>
          </ActionForm>
          <Notice tone="warning">Finance OS does not verify tax rules for your jurisdiction.</Notice>
        </Card>
      ) : null}
    </div>
  );
}
