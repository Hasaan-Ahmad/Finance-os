"use client";
import type { ActionResult } from "@/platform/errors";
import { ActionForm, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";

export type CustomerFormValues = {
  type?: string;
  displayName?: string;
  companyName?: string | null;
  email?: string | null;
  phone?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  taxId?: string | null;
  defaultCurrency?: string | null;
  notes?: string | null;
};

export function CustomerForm({
  action,
  values = {},
  currencies,
  submitLabel,
  returnTo,
  disabled,
}: {
  action: (state: ActionResult<unknown> | null, formData: FormData) => Promise<ActionResult<unknown>>;
  values?: CustomerFormValues;
  currencies: { value: string; label: string }[];
  submitLabel: string;
  returnTo?: string;
  disabled?: boolean;
}) {
  const v = (x: string | null | undefined) => x ?? "";
  return (
    <ActionForm action={action} className="space-y-5">
      {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}
      <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
        <SelectField
          name="type"
          label="Type"
          defaultValue={values.type ?? "COMPANY"}
          options={[
            { value: "COMPANY", label: "Company" },
            { value: "INDIVIDUAL", label: "Individual" },
          ]}
        />
        <TextField name="displayName" label="Name" required maxLength={200} defaultValue={v(values.displayName)} />
        <TextField name="companyName" label="Company name" defaultValue={v(values.companyName)} />
        <TextField name="email" label="Email" type="email" defaultValue={v(values.email)} />
        <TextField name="phone" label="Phone" defaultValue={v(values.phone)} />
        <TextField name="taxId" label="Tax ID" defaultValue={v(values.taxId)} hint="Shown on invoices if set." />
        <TextField name="addressLine1" label="Address line 1" defaultValue={v(values.addressLine1)} />
        <TextField name="addressLine2" label="Address line 2" defaultValue={v(values.addressLine2)} />
        <TextField name="city" label="City" defaultValue={v(values.city)} />
        <TextField name="region" label="Region / state" defaultValue={v(values.region)} />
        <TextField name="postalCode" label="Postal code" defaultValue={v(values.postalCode)} />
        <TextField name="country" label="Country (2-letter code)" maxLength={2} defaultValue={v(values.country)} />
        <SelectField
          name="defaultCurrency"
          label="Default currency"
          defaultValue={values.defaultCurrency ?? ""}
          options={[{ value: "", label: "Workspace default" }, ...currencies]}
        />
        <TextAreaField name="notes" label="Internal notes" className="sm:col-span-2" defaultValue={v(values.notes)} hint="Never printed on invoices." />
      </fieldset>
      {disabled ? null : <SubmitButton>{submitLabel}</SubmitButton>}
    </ActionForm>
  );
}
