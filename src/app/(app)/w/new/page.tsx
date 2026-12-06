import { requireUser } from "@/platform/auth/session";
import { CURRENCIES } from "@/shared/currencies";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Card, PageHeader } from "@/components/ui/primitives";
import { createWorkspaceAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function NewWorkspacePage() {
  await requireUser();
  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <PageHeader title="New business workspace" description="A separate space with its own members, customers, invoices and expenses." />
      <Card className="p-6">
        <ActionForm action={createWorkspaceAction} className="space-y-4">
          <TextField name="name" label="Workspace name" required maxLength={100} />
          <SelectField
            name="defaultCurrency"
            label="Default currency"
            defaultValue="USD"
            options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))}
          />
          <TextField name="timezone" label="Time zone (IANA)" defaultValue="UTC" hint="For example Europe/Berlin or Asia/Karachi. Used to decide what is overdue." />
          <SubmitButton pendingText="Creating…">Create workspace</SubmitButton>
        </ActionForm>
      </Card>
    </main>
  );
}
