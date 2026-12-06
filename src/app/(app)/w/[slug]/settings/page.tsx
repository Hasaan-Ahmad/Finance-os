import { requireWorkspace } from "@/platform/auth/session";
import { getWorkspaceSettings } from "@/modules/settings/service";
import { CURRENCIES } from "@/shared/currencies";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Card } from "@/components/ui/primitives";
import { updateSettingsAction } from "../_actions/settings";

export const dynamic = "force-dynamic";

export default async function GeneralSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const settings = await getWorkspaceSettings(ctx);
  const canEdit = ctx.permissions.has("workspace.settings.update");
  return (
    <Card className="max-w-2xl p-6">
      <ActionForm action={updateSettingsAction.bind(null, slug)} className="space-y-4">
        <fieldset disabled={!canEdit} className="space-y-4">
          <TextField name="name" label="Workspace name" defaultValue={settings.name} required />
          <TextField
            name="timezone"
            label="Time zone (IANA)"
            defaultValue={settings.timezone}
            hint="Decides 'today' for overdue invoices and the current budget month. Example: Asia/Karachi."
          />
          <SelectField
            name="defaultCurrency"
            label="Default currency"
            defaultValue={settings.defaultCurrency}
            options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))}
            hint="Changing it does not alter existing records."
          />
          <SelectField
            name="roundingMode"
            label="Rounding"
            defaultValue={settings.roundingMode}
            options={[
              { value: "HALF_UP", label: "Half up (0.5 rounds away from zero)" },
              { value: "HALF_EVEN", label: "Half even (banker's rounding)" },
            ]}
            hint="Applies to drafts and future invoices only. Issued invoices never change."
          />
          <TextField name="locale" label="Locale" defaultValue={settings.locale} />
        </fieldset>
        {canEdit ? <SubmitButton>Save settings</SubmitButton> : <p className="text-sm text-muted">Only owners and admins can change settings.</p>}
      </ActionForm>
    </Card>
  );
}
