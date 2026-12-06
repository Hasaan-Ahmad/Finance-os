// Zod helpers for Server Actions and services.
import { z } from "zod";
import { DATE_PATTERN, isValidCalendarDate } from "@/shared/dates";
import { AMOUNT_PATTERN } from "@/shared/money";
import { isSupportedCurrency } from "@/shared/currencies";
import { ValidationError, type FieldErrors } from "./errors";

/** Empty strings from HTML forms become undefined. */
export const optionalText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const requiredText = (max = 200, label = "This field") =>
  z.string().trim().min(1, { error: `${label} is required` }).max(max);

export const calendarDate = z
  .string()
  .trim()
  .regex(DATE_PATTERN, { error: "Use YYYY-MM-DD" })
  .refine(isValidCalendarDate, { error: "Invalid date" });

/** Decimal string — never a JS number (INV-01). */
export const decimalString = z
  .string()
  .trim()
  .transform((v) => v.replace(/,/g, ""))
  .pipe(z.string().regex(AMOUNT_PATTERN, { error: "Enter a number with at most 4 decimal places" }));

export const currencyCode = z
  .string()
  .trim()
  .toUpperCase()
  .refine(isSupportedCurrency, { error: "Unsupported currency" });

export const uuid = z.uuid({ error: "Invalid id" });

/** HTML checkbox / boolean flag; absent means false (Zod 4 needs explicit .optional()). */
export const checkbox = z
  .union([z.literal("on"), z.literal("true"), z.literal("false"), z.literal(""), z.boolean()])
  .optional()
  .transform((v) => v === true || v === "on" || v === "true");

export const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .optional()
  .transform((v) => (v ? v : undefined))
  .pipe(z.email({ error: "Invalid email address" }).optional());

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fieldErrors: FieldErrors = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "_form";
      fieldErrors[key] ??= issue.message;
    }
    throw new ValidationError("Please correct the highlighted fields.", fieldErrors);
  }
  return result.data;
}

/** FormData → plain object (single values; repeated keys become arrays). */
export function formToObject(formData: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION")) continue;
    const v = typeof value === "string" ? value : value.name;
    const existing = out[key];
    if (existing === undefined) out[key] = v;
    else out[key] = Array.isArray(existing) ? [...existing, v] : [existing, v];
  }
  return out;
}
