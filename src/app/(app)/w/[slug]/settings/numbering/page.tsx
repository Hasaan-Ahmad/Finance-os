import { requireWorkspace } from "@/platform/auth/session";
import { getDefaultSeries } from "@/modules/settings/service";
import { formatInvoiceNumber } from "@/modules/invoicing/domain/numbering";
import { todayInTimeZone, yearOf } from "@/shared/dates";
import { ActionForm, CheckboxField, SelectField, SubmitButton, TextField } from "@/components/form";
import { Card } from "@/components/ui/primitives";
import { setNextNumberAction, updateNumberingAction } from "../../_actions/settings";

export const dynamic = "force-dynamic";

export default async function NumberingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const series = await getDefaultSeries(ctx);
  const year = yearOf(todayInTimeZone(ctx.settings.timezone));
  const period = series.includeYear ? year : 0;
  const next = series.sequences.find((s) => s.periodYear === period)?.nextValue ?? 1;
  const canEdit = ctx.permissions.has("numbering.configure");
  return (
    <div className="grid max-w-4xl gap-6 md:grid-cols-2">
      <Card className="p-6">
        <p className="text-sm text-muted">Next invoice number</p>
        <p className="tabular mt-1 text-2xl font-semibold">{formatInvoiceNumber(series, period, next)}</p>
        <p className="mt-3 text-xs text-muted">
          Numbers are assigned only when an invoice is issued, inside the same database transaction, so they are unique and gap-free. The year
          comes from the invoice date. Voided numbers are never reused.
        </p>
        {canEdit ? (
          <ActionForm action={setNextNumberAction.bind(null, slug)} className="mt-5 space-y-3">
            <TextField name="nextValue" label="Set next sequence number" type="number" min={next} defaultValue={String(next)} hint="Only upward, e.g. when moving from another tool." />
            <SubmitButton variant="secondary" size="sm">
              Update next number
            </SubmitButton>
          </ActionForm>
        ) : null}
      </Card>
      {canEdit ? (
        <Card className="p-6">
          <ActionForm action={updateNumberingAction.bind(null, slug)} className="space-y-3">
            <p className="font-medium">Format</p>
            <TextField name="prefix" label="Prefix" defaultValue={series.prefix} maxLength={10} />
            <SelectField
              name="separator"
              label="Separator"
              defaultValue={series.separator === "" ? "none" : series.separator}
              options={[
                { value: "-", label: "Dash (INV-2026-001)" },
                { value: "/", label: "Slash (INV/2026/001)" },
                { value: "none", label: "None (INV2026001)" },
              ]}
            />
            <CheckboxField name="includeYear" label="Include year (restart each year)" defaultChecked={series.includeYear} />
            <TextField name="padding" label="Minimum digits" type="number" min={1} max={8} defaultValue={String(series.padding)} />
            <SubmitButton>Save format</SubmitButton>
            <p className="text-xs text-muted">A different format starts its own counter. Existing invoice numbers never change.</p>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
