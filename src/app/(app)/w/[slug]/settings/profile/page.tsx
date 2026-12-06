import { requireWorkspace } from "@/platform/auth/session";
import { getBusinessProfile } from "@/modules/settings/service";
import { taxIdsOf } from "@/modules/invoicing/document";
import { ActionForm, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Card, Notice } from "@/components/ui/primitives";
import { updateProfileAction } from "../../_actions/settings";

export const dynamic = "force-dynamic";

export default async function ProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const p = await getBusinessProfile(ctx);
  const tax = taxIdsOf(p.taxIdentifiers)[0];
  const canEdit = ctx.permissions.has("business_profile.update");
  const v = (x: string | null) => x ?? "";
  return (
    <Card className="max-w-3xl p-6">
      <div className="mb-4">
        <Notice tone="info">Saved once, used on every new invoice. Issued invoices keep the details they were issued with.</Notice>
      </div>
      <ActionForm action={updateProfileAction.bind(null, slug)}>
        <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
          <TextField name="legalName" label="Legal name" defaultValue={v(p.legalName)} hint="Required before issuing invoices." />
          <TextField name="displayName" label="Display name" defaultValue={v(p.displayName)} />
          <TextField name="email" label="Email" type="email" defaultValue={v(p.email)} />
          <TextField name="phone" label="Phone" defaultValue={v(p.phone)} />
          <TextField name="website" label="Website" defaultValue={v(p.website)} />
          <TextField name="addressLine1" label="Address line 1" defaultValue={v(p.addressLine1)} />
          <TextField name="addressLine2" label="Address line 2" defaultValue={v(p.addressLine2)} />
          <TextField name="city" label="City" defaultValue={v(p.city)} />
          <TextField name="region" label="Region / state" defaultValue={v(p.region)} />
          <TextField name="postalCode" label="Postal code" defaultValue={v(p.postalCode)} />
          <TextField name="country" label="Country (2-letter code)" maxLength={2} defaultValue={v(p.country)} />
          <TextField name="taxIdLabel" label="Tax ID label" defaultValue={tax?.label ?? "Tax ID"} hint="e.g. VAT, NTN, GSTIN" />
          <TextField name="taxIdValue" label="Tax ID" defaultValue={tax?.value ?? ""} />
          <TextField name="defaultPaymentTermsDays" label="Default payment terms (days)" type="number" min={0} max={365} defaultValue={String(p.defaultPaymentTermsDays)} />
          <TextAreaField name="defaultPaymentInstructions" label="Default payment instructions" className="sm:col-span-2" defaultValue={v(p.defaultPaymentInstructions)} />
          <TextAreaField name="defaultTerms" label="Default terms" defaultValue={v(p.defaultTerms)} />
          <TextAreaField name="defaultNotes" label="Default invoice notes" defaultValue={v(p.defaultNotes)} />
        </fieldset>
        {canEdit ? (
          <div className="mt-5">
            <SubmitButton>Save profile</SubmitButton>
          </div>
        ) : null}
      </ActionForm>
      <p className="mt-6 text-xs text-faint">Logo upload is planned; invoices currently show your business name.</p>
    </Card>
  );
}
