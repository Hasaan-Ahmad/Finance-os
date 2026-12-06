"use client";
// Server Action forms with pending state, error banners and field errors.
import { createContext, useActionState, useContext, useId, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/platform/errors";
import { Button, Input, Label, Notice, Select, Textarea, type ButtonProps } from "./ui/primitives";

type FormAction = (state: ActionResult<unknown> | null, formData: FormData) => Promise<ActionResult<unknown>>;

const FieldErrorContext = createContext<Record<string, string> | undefined>(undefined);

export function ActionForm({
  action,
  children,
  className,
  successMessage,
}: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  successMessage?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form action={formAction} className={className} noValidate>
      {state && !state.ok ? (
        <div className="mb-4">
          <Notice tone="danger">{state.error}</Notice>
        </div>
      ) : null}
      {state && state.ok && (state.message || successMessage) ? (
        <div className="mb-4">
          <Notice tone="positive">{state.message ?? successMessage}</Notice>
        </div>
      ) : null}
      <FieldErrorContext.Provider value={state && !state.ok ? state.fieldErrors : undefined}>{children}</FieldErrorContext.Provider>
    </form>
  );
}

export function useFieldError(name: string) {
  return useContext(FieldErrorContext)?.[name];
}

export function SubmitButton({ children, pendingText, ...props }: ButtonProps & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-busy={pending} {...props}>
      {pending ? (pendingText ?? "Saving…") : children}
    </Button>
  );
}

type FieldProps = { name: string; label: string; hint?: string; className?: string };

function FieldShell({ name, label, hint, className, id, children }: FieldProps & { id: string; children: ReactNode }) {
  const error = useFieldError(name);
  return (
    <div className={className}>
      <Label htmlFor={id}>{label}</Label>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-faint">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextField({ name, label, hint, className, ...input }: FieldProps & Omit<ComponentProps<"input">, "name">) {
  const id = useId();
  const error = useFieldError(name);
  return (
    <FieldShell name={name} label={label} hint={hint} className={className} id={id}>
      <Input id={id} name={name} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} {...input} />
    </FieldShell>
  );
}

export function TextAreaField({ name, label, hint, className, ...input }: FieldProps & Omit<ComponentProps<"textarea">, "name">) {
  const id = useId();
  const error = useFieldError(name);
  return (
    <FieldShell name={name} label={label} hint={hint} className={className} id={id}>
      <Textarea id={id} name={name} aria-invalid={!!error} {...input} />
    </FieldShell>
  );
}

export function SelectField({
  name,
  label,
  hint,
  className,
  options,
  ...select
}: FieldProps & Omit<ComponentProps<"select">, "name"> & { options: { value: string; label: string }[] }) {
  const id = useId();
  const error = useFieldError(name);
  return (
    <FieldShell name={name} label={label} hint={hint} className={className} id={id}>
      <Select id={id} name={name} aria-invalid={!!error} {...select}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </FieldShell>
  );
}

export function CheckboxField({ name, label, defaultChecked }: { name: string; label: string; defaultChecked?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <input id={id} type="checkbox" name={name} defaultChecked={defaultChecked} className="h-4 w-4 accent-[var(--color-accent)]" />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  );
}
