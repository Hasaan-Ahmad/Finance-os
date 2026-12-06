// Workspace settings, business profile, tax rates, invoice numbering.
import { z } from "zod";
import { prisma } from "@/platform/db";
import { recordAudit } from "@/platform/audit";
import { ConflictError, DomainRuleError, NotFoundError, ValidationError } from "@/platform/errors";
import { checkbox, currencyCode, decimalString, optionalEmail, optionalText, parseInput, requiredText } from "@/platform/validation";
import { isValidTimeZone, yearOf } from "@/shared/dates";
import { Decimal } from "@/shared/money";
import { actorOf, authorize, type WorkspaceContext } from "@/modules/workspace/context";
import { formatInvoiceNumber, validateSeriesFormat } from "@/modules/invoicing/domain/numbering";

// ── Workspace settings (WORKSPACE-007) ────────────────────────────────────

const settingsInput = z.object({
  name: requiredText(100, "Name"),
  timezone: z.string().refine(isValidTimeZone, { error: "Unknown time zone" }),
  defaultCurrency: currencyCode,
  roundingMode: z.enum(["HALF_UP", "HALF_EVEN"]),
  locale: z.string().trim().min(2).max(20),
});

export async function getWorkspaceSettings(ctx: WorkspaceContext) {
  authorize(ctx, "workspace.read");
  const settings = await prisma.workspaceSettings.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
  return { ...settings, name: ctx.name, slug: ctx.slug };
}

export async function updateWorkspaceSettings(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "workspace.settings.update");
  const input = parseInput(settingsInput, raw);
  await prisma.$transaction(async (tx) => {
    const before = await tx.workspaceSettings.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
    await tx.organization.update({ where: { id: ctx.workspaceId }, data: { name: input.name } });
    await tx.workspaceSettings.update({
      where: { workspaceId: ctx.workspaceId },
      data: {
        timezone: input.timezone,
        defaultCurrency: input.defaultCurrency,
        roundingMode: input.roundingMode,
        locale: input.locale,
        version: { increment: 1 },
      },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "workspace.settings_updated",
      entityType: "workspace",
      entityId: ctx.workspaceId,
      summary: "Workspace settings updated",
      changes: {
        timezone: [before.timezone, input.timezone],
        defaultCurrency: [before.defaultCurrency, input.defaultCurrency],
        roundingMode: [before.roundingMode, input.roundingMode],
      },
    });
  });
}

// ── Business profile (PROFILE-001) ────────────────────────────────────────

const profileInput = z.object({
  legalName: optionalText(200),
  displayName: optionalText(200),
  email: optionalEmail,
  phone: optionalText(50),
  website: optionalText(200),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(100),
  region: optionalText(100),
  postalCode: optionalText(30),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(z.string().regex(/^[A-Z]{2}$/, { error: "Use a 2-letter country code" }).optional()),
  taxIdLabel: optionalText(30),
  taxIdValue: optionalText(100),
  defaultPaymentTermsDays: z.coerce.number().int().min(0).max(365),
  defaultTerms: optionalText(2000),
  defaultPaymentInstructions: optionalText(2000),
  defaultNotes: optionalText(2000),
});

export async function getBusinessProfile(ctx: WorkspaceContext) {
  authorize(ctx, "workspace.read");
  return prisma.businessProfile.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
}

export async function updateBusinessProfile(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "business_profile.update");
  const input = parseInput(profileInput, raw);
  const { taxIdLabel, taxIdValue, ...rest } = input;
  await prisma.$transaction(async (tx) => {
    await tx.businessProfile.update({
      where: { workspaceId: ctx.workspaceId },
      data: {
        legalName: rest.legalName ?? null,
        displayName: rest.displayName ?? null,
        email: rest.email ?? null,
        phone: rest.phone ?? null,
        website: rest.website ?? null,
        addressLine1: rest.addressLine1 ?? null,
        addressLine2: rest.addressLine2 ?? null,
        city: rest.city ?? null,
        region: rest.region ?? null,
        postalCode: rest.postalCode ?? null,
        country: rest.country ?? null,
        taxIdentifiers: taxIdValue ? [{ label: taxIdLabel ?? "Tax ID", value: taxIdValue }] : [],
        defaultPaymentTermsDays: rest.defaultPaymentTermsDays,
        defaultTerms: rest.defaultTerms ?? null,
        defaultPaymentInstructions: rest.defaultPaymentInstructions ?? null,
        defaultNotes: rest.defaultNotes ?? null,
        version: { increment: 1 },
      },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "business_profile.updated",
      entityType: "business_profile",
      summary: "Business profile updated (issued invoices are unaffected)",
    });
  });
}

// ── Tax rates (TAX-001) ───────────────────────────────────────────────────

const taxRateInput = z.object({
  name: requiredText(50, "Name"),
  ratePercent: decimalString.refine((v) => new Decimal(v).gte(0) && new Decimal(v).lte(100), {
    error: "Rate must be between 0 and 100",
  }),
  description: optionalText(200),
});

export async function listTaxRates(ctx: WorkspaceContext, opts: { includeArchived?: boolean } = {}) {
  authorize(ctx, "workspace.read");
  return prisma.taxRate.findMany({
    where: { workspaceId: ctx.workspaceId, ...(opts.includeArchived ? {} : { archivedAt: null }) },
    orderBy: [{ archivedAt: "asc" }, { name: "asc" }],
  });
}

export async function createTaxRate(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "taxes.configure");
  const input = parseInput(taxRateInput, raw);
  await prisma.$transaction(async (tx) => {
    const rate = await tx.taxRate.create({
      data: { workspaceId: ctx.workspaceId, name: input.name, ratePercent: input.ratePercent, description: input.description ?? null },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "tax_rate.created",
      entityType: "tax_rate",
      entityId: rate.id,
      summary: `Tax rate ${input.name} (${input.ratePercent}%) created`,
    });
  });
}

/** Editing a rate affects drafts only; issued invoices keep their snapshot. */
export async function updateTaxRate(ctx: WorkspaceContext, id: string, raw: unknown) {
  authorize(ctx, "taxes.configure");
  const input = parseInput(taxRateInput, raw);
  await prisma.$transaction(async (tx) => {
    const result = await tx.taxRate.updateMany({
      where: { id, workspaceId: ctx.workspaceId },
      data: { name: input.name, ratePercent: input.ratePercent, description: input.description ?? null },
    });
    if (result.count === 0) throw new NotFoundError();
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "tax_rate.updated",
      entityType: "tax_rate",
      entityId: id,
      summary: `Tax rate ${input.name} set to ${input.ratePercent}%`,
    });
  });
}

export async function setTaxRateArchived(ctx: WorkspaceContext, id: string, archived: boolean) {
  authorize(ctx, "taxes.configure");
  await prisma.$transaction(async (tx) => {
    const result = await tx.taxRate.updateMany({
      where: { id, workspaceId: ctx.workspaceId },
      data: { archivedAt: archived ? new Date() : null },
    });
    if (result.count === 0) throw new NotFoundError();
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: archived ? "tax_rate.archived" : "tax_rate.restored",
      entityType: "tax_rate",
      entityId: id,
      summary: archived ? "Tax rate archived" : "Tax rate restored",
    });
  });
}

// ── Invoice numbering (NUMBER-001) ────────────────────────────────────────

const seriesInput = z.object({
  prefix: z.string().trim(),
  separator: z.enum(["-", "/", "none"]).transform((v) => (v === "none" ? "" : v)),
  includeYear: checkbox,
  padding: z.coerce.number().int(),
});

export async function getDefaultSeries(ctx: WorkspaceContext) {
  authorize(ctx, "workspace.read");
  const series = await prisma.invoiceNumberSeries.findFirst({
    where: { workspaceId: ctx.workspaceId, isDefault: true },
    include: { sequences: true },
  });
  if (!series) throw new NotFoundError("No numbering series configured");
  return series;
}

/** Changing the format selects (or creates) a matching series; existing numbers never change. */
export async function updateNumbering(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "numbering.configure");
  const input = parseInput(seriesInput, raw);
  const problem = validateSeriesFormat(input);
  if (problem) throw new ValidationError(problem);
  await prisma.$transaction(async (tx) => {
    const existing = await tx.invoiceNumberSeries.findFirst({
      where: {
        workspaceId: ctx.workspaceId,
        prefix: input.prefix,
        separator: input.separator,
        includeYear: input.includeYear,
        padding: input.padding,
      },
    });
    await tx.invoiceNumberSeries.updateMany({ where: { workspaceId: ctx.workspaceId }, data: { isDefault: false } });
    const series = existing
      ? await tx.invoiceNumberSeries.update({ where: { id: existing.id }, data: { isDefault: true } })
      : await tx.invoiceNumberSeries.create({ data: { workspaceId: ctx.workspaceId, ...input, isDefault: true } });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "numbering.configured",
      entityType: "invoice_number_series",
      entityId: series.id,
      summary: `Invoice numbering set to ${formatInvoiceNumber(input, 2026, 1).replace("2026", "YYYY")}`,
    });
  });
}

/** Set the next number for the current period; only upward (NUMBER-001 criterion 3). */
export async function setNextNumber(ctx: WorkspaceContext, raw: unknown, today: string) {
  authorize(ctx, "numbering.configure");
  const { nextValue } = parseInput(z.object({ nextValue: z.coerce.number().int().min(1).max(99_999_999) }), raw);
  await prisma.$transaction(async (tx) => {
    const series = await tx.invoiceNumberSeries.findFirst({ where: { workspaceId: ctx.workspaceId, isDefault: true } });
    if (!series) throw new NotFoundError();
    const periodYear = series.includeYear ? yearOf(today) : 0;
    const current = await tx.invoiceNumberSequence.findUnique({
      where: { seriesId_periodYear: { seriesId: series.id, periodYear } },
    });
    const currentNext = current?.nextValue ?? 1;
    if (nextValue <= currentNext - 1 || (current && nextValue < currentNext)) {
      throw new DomainRuleError(
        "NEXT_NUMBER_TOO_LOW",
        `The next number must be at least ${currentNext}. Issued numbers are never reused.`,
      );
    }
    await tx.invoiceNumberSequence.upsert({
      where: { seriesId_periodYear: { seriesId: series.id, periodYear } },
      create: { seriesId: series.id, workspaceId: ctx.workspaceId, periodYear, nextValue },
      update: { nextValue },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "numbering.next_number_set",
      entityType: "invoice_number_series",
      entityId: series.id,
      summary: `Next invoice number set to ${formatInvoiceNumber(series, periodYear, nextValue)}`,
    });
  });
}

export { ConflictError };
