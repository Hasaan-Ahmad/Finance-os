import { requireWorkspace } from "@/platform/auth/session";
import { listAccounts } from "@/modules/expenses/service";
import { CURRENCIES } from "@/shared/currencies";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Button, Card, CardHeader, EmptyState, Table, Td, Th } from "@/components/ui/primitives";
import { archiveAccountAction, createAccountAction } from "../../_actions/settings";

export const dynamic = "force-dynamic";

export default async function AccountsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const accounts = await listAccounts(ctx);
  const canEdit = ctx.permissions.has("accounts.manage");
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader title="Financial accounts" description="Bank accounts, cards and cash that expenses are paid from. Full account numbers are never stored." />
        {accounts.length === 0 ? (
          <EmptyState title="No accounts yet" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Type</Th>
                <Th>Currency</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id}>
                  <Td>
                    {a.name}
                    {a.last4 ? <span className="text-muted"> ····{a.last4}</span> : null}
                    {a.archivedAt ? <Badge className="ml-1.5">Archived</Badge> : null}
                    {a.institutionName ? <span className="block text-xs text-muted">{a.institutionName}</span> : null}
                  </Td>
                  <Td className="capitalize">{a.type.toLowerCase()}</Td>
                  <Td>{a.currency}</Td>
                  <Td className="text-right">
                    {canEdit ? (
                      <form action={archiveAccountAction.bind(null, slug, a.id, !a.archivedAt)}>
                        <Button type="submit" size="sm" variant="ghost">
                          {a.archivedAt ? "Restore" : "Archive"}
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
        <Card className="p-5">
          <ActionForm action={createAccountAction.bind(null, slug)} className="space-y-3">
            <p className="font-medium">Add account</p>
            <TextField name="name" label="Name" required placeholder="Main business account" />
            <SelectField
              name="type"
              label="Type"
              options={[
                { value: "BANK", label: "Bank" },
                { value: "CARD", label: "Card" },
                { value: "CASH", label: "Cash" },
                { value: "OTHER", label: "Other" },
              ]}
            />
            <SelectField name="currency" label="Currency" defaultValue={ctx.settings.defaultCurrency} options={CURRENCIES.map((c) => ({ value: c.code, label: c.code }))} />
            <TextField name="institutionName" label="Institution" />
            <TextField name="last4" label="Last 4 digits" maxLength={4} inputMode="numeric" />
            <SubmitButton>Add account</SubmitButton>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
