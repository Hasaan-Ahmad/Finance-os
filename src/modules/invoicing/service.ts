// Invoicing use cases (INVOICE-*, NUMBER-002). Financial operations run in
// single transactions with explicit row locks (Architecture §11.11).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma, type Tx } from "@/platform/db";
import { recordAudit, recordOutbox } from "@/platform/audit";
import { ConflictError, DomainRuleError, NotFoundError, ValidationError } from "@/platform/errors";
import { calendarDate, currencyCode, decimalString, optionalText, parseInput, uuid } from "@/platform/validation";
import { getCurrency } from "@/shared/currencies";
import { addDays, fromDbDate, toDbDate, todayInTimeZone, yearOf } from "@/shared/dates";
import { canonicalJson, sha256Hex } from "@/shared/canonical-json";
import { MoneyError } from "@/shared/money";
import { actorOf, authorize, type WorkspaceContext } from "@/modules/workspace/context";
import { CALC_VERSION, calculateInvoice, type CalcResult } from "./domain/calculate";
import { formatInvoiceNumber, periodYearFor } from "./domain/numbering";
import { deriveDisplayStatus, type InvoiceDisplayStatus } from "./domain/status";

const TX_OPTIONS = { timeout: 15_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };

// ── Input schemas ──────────────────────────────────────────────────────────

const lineInput = z.object({
  description: z.string().trim().min(1, { error: "Description is required" }).max(2000),
  quantity: decimalString,
  unitPrice: decimalString,
  taxRateIds: z.array(uuid).max(5).default([]),
});

export const draftInput = z
  .object({
    customerId: uuid,
    invoiceDate: calendarDate,
    dueDate: calendarDate,
    currency: currencyCode,
    discountType: z.enum(["NONE", "PERCENT", "FIXED"]),
    discountValue: decimalString.default("0"),
    notes: optionalText(5000),
    terms: optionalText(5000),
    paymentInstructions: optionalText(5000),
    internalNote: optionalText(5000),
    lines: z.array(lineInput).min(1, { error: "Add at least one line" }).max(200),
  })
  .refine((v) => v.dueDate >= v.invoiceDate, { error: "Due date cannot be before the invoice date", path: ["dueDate"] });
export type DraftInput = z.input<typeof draftInput>;

// ── Helpers ────────────────────────────────────────────────────────────────

function dec(value: Prisma.Decimal | string | number, places?: number): string {
  const s = typeof value === "object" ? value.toString() : String(value);
  return places === undefined ? s : new Prisma.Decimal(s).toFixed(places);
}

async function lockInvoice(tx: Tx, ctx: WorkspaceContext, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "invoice" WHERE "id" = ${id}::uuid AND "workspaceId" = ${ctx.workspaceId} FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundError("Invoice not found.");
}

async function loadTaxRates(tx: Tx, ctx: WorkspaceContext, ids: readonly string[], allowArchived: ReadonlySet<string>) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map<string, { id: string; name: string; ratePercent: string }>();
  const rates = await tx.taxRate.findMany({ where: { workspaceId: ctx.workspaceId, id: { in: unique } } });
  const map = new Map(rates.map((r) => [r.id, { id: r.id, name: r.name, ratePercent: dec(r.ratePercent), archived: !!r.archivedAt }]));
  for (const id of unique) {
    const rate = map.get(id);
    if (!rate) throw new ValidationError("A selected tax rate does not exist.");
    if (rate.archived && !allowArchived.has(id)) {
      throw new ValidationError(`Tax rate "${rate.name}" is archived and cannot be added.`);
    }
  }
  return new Map([...map].map(([id, r]) => [id, { id: r.id, name: r.name, ratePercent: r.ratePercent }]));
}

function calculate(
  input: z.output<typeof draftInput>,
  rates: Map<string, { id: string; name: string; ratePercent: string }>,
  roundingMode: WorkspaceContext["settings"]["roundingMode"],
): CalcResult {
  try {
    return calculateInvoice({
      minorUnits: getCurrency(input.currency).minorUnits,
      roundingMode,
      discountType: input.discountType,
      discountValue: input.discountValue,
      lines: input.lines.map((l) => ({
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        taxRates: l.taxRateIds.map((id) => rates.get(id)!),
      })),
    });
  } catch (error) {
    if (error instanceof MoneyError) throw new ValidationError(error.message, { _form: error.message });
    throw error;
  }
}

/** Replace a draft's lines, line taxes and tax totals with freshly calculated values. */
async function writeDraftContent(
  tx: Tx,
  ctx: WorkspaceContext,
  invoiceId: string,
  input: z.output<typeof draftInput>,
  rates: Map<string, { id: string; name: string; ratePercent: string }>,
  calc: CalcResult,
) {
  await tx.invoiceLine.deleteMany({ where: { invoiceId, workspaceId: ctx.workspaceId } });
  await tx.invoiceTaxTotal.deleteMany({ where: { invoiceId, workspaceId: ctx.workspaceId } });
  const lineRows = input.lines.map((line, index) => ({
    id: randomUUID(),
    workspaceId: ctx.workspaceId,
    invoiceId,
    position: index,
    description: line.description,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    lineSubtotal: calc.lines[index]!.lineSubtotal,
    allocatedDiscount: calc.lines[index]!.allocatedDiscount,
    taxableAmount: calc.lines[index]!.taxableAmount,
  }));
  await tx.invoiceLine.createMany({ data: lineRows });
  const taxRows = input.lines.flatMap((line, index) =>
    [...new Set(line.taxRateIds)].map((taxRateId) => ({
      workspaceId: ctx.workspaceId,
      lineId: lineRows[index]!.id,
      taxRateId,
      taxName: rates.get(taxRateId)!.name,
      ratePercent: rates.get(taxRateId)!.ratePercent,
    })),
  );
  if (taxRows.length) await tx.invoiceLineTax.createMany({ data: taxRows });
  if (calc.taxes.length) {
    await tx.invoiceTaxTotal.createMany({
      data: calc.taxes.map((t, position) => ({
        workspaceId: ctx.workspaceId,
        invoiceId,
        position,
        taxName: t.name,
        ratePercent: t.ratePercent,
        taxableBase: t.taxableBase,
        taxAmount: t.taxAmount,
      })),
    });
  }
}

async function requireCustomer(tx: Tx, ctx: WorkspaceContext, customerId: string) {
  const customer = await tx.customer.findFirst({ where: { id: customerId, workspaceId: ctx.workspaceId } });
  if (!customer) throw new ValidationError("Customer not found.", { customerId: "Choose a customer" });
  return customer;
}

// ── Drafts ─────────────────────────────────────────────────────────────────

export async function createDraft(ctx: WorkspaceContext, raw: unknown): Promise<string> {
  authorize(ctx, "invoices.write_draft");
  const input = parseInput(draftInput, raw);
  return prisma.$transaction(async (tx) => {
    await requireCustomer(tx, ctx, input.customerId);
    const rates = await loadTaxRates(tx, ctx, input.lines.flatMap((l) => l.taxRateIds), new Set());
    const calc = calculate(input, rates, ctx.settings.roundingMode);
    const invoice = await tx.invoice.create({
      data: {
        workspaceId: ctx.workspaceId,
        customerId: input.customerId,
        invoiceDate: toDbDate(input.invoiceDate),
        dueDate: toDbDate(input.dueDate),
        currency: input.currency,
        discountType: input.discountType,
        discountValue: input.discountType === "NONE" ? "0" : input.discountValue,
        notes: input.notes ?? null,
        terms: input.terms ?? null,
        paymentInstructions: input.paymentInstructions ?? null,
        internalNote: input.internalNote ?? null,
        subtotal: calc.subtotal,
        discountTotal: calc.discountTotal,
        taxTotal: calc.taxTotal,
        total: calc.total,
        calcVersion: CALC_VERSION,
        roundingMode: ctx.settings.roundingMode,
        createdById: ctx.userId,
      },
    });
    await writeDraftContent(tx, ctx, invoice.id, input, rates, calc);
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "invoice.draft_created",
      entityType: "invoice",
      entityId: invoice.id,
      summary: "Draft invoice created",
    });
    return invoice.id;
  }, TX_OPTIONS);
}

export async function updateDraft(ctx: WorkspaceContext, id: string, expectedVersion: number, raw: unknown) {
  authorize(ctx, "invoices.write_draft");
  const input = parseInput(draftInput, raw);
  await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, ctx, id);
    const current = await tx.invoice.findFirstOrThrow({
      where: { id, workspaceId: ctx.workspaceId },
      include: { lines: { include: { taxes: { select: { taxRateId: true } } } } },
    });
    if (current.status !== "DRAFT") throw new ConflictError("NOT_DRAFT", "Only draft invoices can be edited.");
    if (current.version !== expectedVersion) {
      throw new ConflictError("VERSION_CONFLICT", "This invoice was changed by someone else. Reload to continue.");
    }
    await requireCustomer(tx, ctx, input.customerId);
    const previouslyLinked = new Set(current.lines.flatMap((l) => l.taxes.map((t) => t.taxRateId)));
    const rates = await loadTaxRates(tx, ctx, input.lines.flatMap((l) => l.taxRateIds), previouslyLinked);
    const calc = calculate(input, rates, ctx.settings.roundingMode);
    await writeDraftContent(tx, ctx, id, input, rates, calc);
    await tx.invoice.update({
      where: { id },
      data: {
        customerId: input.customerId,
        invoiceDate: toDbDate(input.invoiceDate),
        dueDate: toDbDate(input.dueDate),
        currency: input.currency,
        discountType: input.discountType,
        discountValue: input.discountType === "NONE" ? "0" : input.discountValue,
        notes: input.notes ?? null,
        terms: input.terms ?? null,
        paymentInstructions: input.paymentInstructions ?? null,
        internalNote: input.internalNote ?? null,
        subtotal: calc.subtotal,
        discountTotal: calc.discountTotal,
        taxTotal: calc.taxTotal,
        total: calc.total,
        roundingMode: ctx.settings.roundingMode,
        version: { increment: 1 },
      },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "invoice.draft_updated",
      entityType: "invoice",
      entityId: id,
      summary: "Draft invoice updated",
    });
  }, TX_OPTIONS);
}

export async function deleteDraft(ctx: WorkspaceContext, id: string) {
  authorize(ctx, "invoices.write_draft");
  await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, ctx, id);
    const invoice = await tx.invoice.findFirstOrThrow({ where: { id, workspaceId: ctx.workspaceId } });
    if (invoice.status !== "DRAFT") {
      throw new DomainRuleError("NOT_DRAFT", "Issued invoices cannot be deleted. Void them instead.");
    }
    await tx.invoice.delete({ where: { id } });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "invoice.draft_deleted",
      entityType: "invoice",
      entityId: id,
      summary: "Draft invoice deleted (no number had been assigned)",
    });
  }, TX_OPTIONS);
}

// ── Issue (INVOICE-005, NUMBER-002, INV-07, INV-09..11) ─────────────────────

export async function issueInvoice(ctx: WorkspaceContext, id: string, expectedVersion: number) {
  authorize(ctx, "invoices.issue");
  return prisma.$transaction(async (tx) => {
    await lockInvoice(tx, ctx, id);
    const invoice = await tx.invoice.findFirstOrThrow({
      where: { id, workspaceId: ctx.workspaceId },
      include: {
        customer: true,
        lines: { orderBy: { position: "asc" }, include: { taxes: true } },
      },
    });
    if (invoice.status !== "DRAFT") throw new ConflictError("ALREADY_ISSUED", "This invoice has already been issued.");
    if (invoice.version !== expectedVersion) {
      throw new ConflictError("VERSION_CONFLICT", "This invoice was changed by someone else. Reload to continue.");
    }
    if (invoice.lines.length === 0) throw new DomainRuleError("NO_LINES", "Add at least one line before issuing.");
    const profile = await tx.businessProfile.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
    if (!profile.legalName) {
      throw new DomainRuleError("PROFILE_INCOMPLETE", "Complete your business profile (legal name) before issuing invoices.");
    }

    // Recalculate with the current values of the linked tax rates (rate edits affect drafts only).
    const linked = new Set(invoice.lines.flatMap((l) => l.taxes.map((t) => t.taxRateId)));
    const rates = await loadTaxRates(tx, ctx, [...linked], linked);
    const input = parseInput(draftInput, {
      customerId: invoice.customerId,
      invoiceDate: fromDbDate(invoice.invoiceDate),
      dueDate: fromDbDate(invoice.dueDate),
      currency: invoice.currency,
      discountType: invoice.discountType,
      discountValue: dec(invoice.discountValue),
      notes: invoice.notes ?? undefined,
      terms: invoice.terms ?? undefined,
      paymentInstructions: invoice.paymentInstructions ?? undefined,
      internalNote: invoice.internalNote ?? undefined,
      lines: invoice.lines.map((l) => ({
        description: l.description,
        quantity: dec(l.quantity),
        unitPrice: dec(l.unitPrice),
        taxRateIds: l.taxes.map((t) => t.taxRateId),
      })),
    });
    const calc = calculate(input, rates, invoice.roundingMode);
    await writeDraftContent(tx, ctx, id, input, rates, calc);

    // Gap-free number from the locked counter row (never a PostgreSQL SEQUENCE).
    const series = await tx.invoiceNumberSeries.findFirst({ where: { workspaceId: ctx.workspaceId, isDefault: true } });
    if (!series) throw new DomainRuleError("NO_SERIES", "Configure invoice numbering first.");
    const invoiceDate = fromDbDate(invoice.invoiceDate);
    const periodYear = periodYearFor(series, invoiceDate);
    await tx.$executeRaw`
      INSERT INTO "invoice_number_sequence" ("seriesId", "workspaceId", "periodYear", "nextValue")
      VALUES (${series.id}::uuid, ${ctx.workspaceId}, ${periodYear}, 1)
      ON CONFLICT ("seriesId", "periodYear") DO NOTHING`;
    const [counter] = await tx.$queryRaw<{ assigned: number }[]>`
      UPDATE "invoice_number_sequence" SET "nextValue" = "nextValue" + 1
      WHERE "seriesId" = ${series.id}::uuid AND "periodYear" = ${periodYear}
      RETURNING "nextValue" - 1 AS "assigned"`;
    if (!counter) throw new Error("Invoice number counter missing");
    const number = formatInvoiceNumber(series, periodYear, Number(counter.assigned));

    const minorUnits = getCurrency(invoice.currency).minorUnits;
    const snapshot = {
      calcVersion: CALC_VERSION,
      roundingMode: invoice.roundingMode,
      number,
      invoiceDate,
      dueDate: fromDbDate(invoice.dueDate),
      currency: { code: invoice.currency, minorUnits },
      business: {
        legalName: profile.legalName,
        displayName: profile.displayName,
        email: profile.email,
        phone: profile.phone,
        website: profile.website,
        addressLines: [profile.addressLine1, profile.addressLine2].filter(Boolean),
        city: profile.city,
        region: profile.region,
        postalCode: profile.postalCode,
        country: profile.country,
        taxIdentifiers: profile.taxIdentifiers,
        logoFileId: profile.logoFileId,
      },
      customer: {
        id: invoice.customer.id,
        displayName: invoice.customer.displayName,
        companyName: invoice.customer.companyName,
        email: invoice.customer.email,
        phone: invoice.customer.phone,
        addressLines: [invoice.customer.addressLine1, invoice.customer.addressLine2].filter(Boolean),
        city: invoice.customer.city,
        region: invoice.customer.region,
        postalCode: invoice.customer.postalCode,
        country: invoice.customer.country,
        taxIdentifiers: invoice.customer.taxIdentifiers,
      },
      lines: input.lines.map((l, i) => ({
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        taxes: l.taxRateIds.map((tid) => ({ name: rates.get(tid)!.name, ratePercent: rates.get(tid)!.ratePercent })),
        ...calc.lines[i],
      })),
      discount: { type: invoice.discountType, value: dec(invoice.discountValue) },
      taxes: calc.taxes,
      totals: { subtotal: calc.subtotal, discountTotal: calc.discountTotal, taxTotal: calc.taxTotal, total: calc.total },
      notes: invoice.notes,
      terms: invoice.terms,
      paymentInstructions: invoice.paymentInstructions,
    };
    const snapshotHash = sha256Hex(canonicalJson(snapshot));

    await tx.invoice.update({
      where: { id },
      data: {
        status: "ISSUED",
        number,
        seriesId: series.id,
        subtotal: calc.subtotal,
        discountTotal: calc.discountTotal,
        taxTotal: calc.taxTotal,
        total: calc.total,
        issuedAt: new Date(),
        issuedById: ctx.userId,
        snapshot,
        snapshotHash,
        version: { increment: 1 },
      },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "invoice.issued",
      entityType: "invoice",
      entityId: id,
      summary: `Invoice ${number} issued`,
      changes: { number, total: calc.total, currency: invoice.currency },
    });
    await recordOutbox(tx, {
      workspaceId: ctx.workspaceId,
      type: "invoice.issued",
      aggregateType: "invoice",
      aggregateId: id,
      payload: { invoiceId: id, number, currency: invoice.currency, total: calc.total, customerId: invoice.customerId },
    });
    const backdated = series.includeYear && periodYear < yearOf(todayInTimeZone(ctx.settings.timezone));
    return { number, backdated };
  }, TX_OPTIONS);
}

// ── Void, due date (INVOICE-006, INVOICE-010) ──────────────────────────────

export async function voidInvoice(ctx: WorkspaceContext, id: string, rawReason: unknown) {
  authorize(ctx, "invoices.void");
  const { reason } = parseInput(z.object({ reason: z.string().trim().min(3, { error: "Give a reason (at least 3 characters)" }).max(500) }), rawReason);
  await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, ctx, id);
    const invoice = await tx.invoice.findFirstOrThrow({ where: { id, workspaceId: ctx.workspaceId } });
    if (invoice.status !== "ISSUED") throw new ConflictError("NOT_ISSUED", "Only issued invoices can be voided.");
    const active = await tx.paymentAllocation.count({ where: { invoiceId: id, reversedAt: null } });
    if (active > 0) {
      throw new DomainRuleError(
        "HAS_ALLOCATIONS",
        `This invoice has ${active} active payment allocation(s). Reverse them before voiding.`,
      );
    }
    await tx.invoice.update({
      where: { id },
      data: { status: "VOID", voidedAt: new Date(), voidedById: ctx.userId, voidReason: reason, version: { increment: 1 } },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "invoice.voided",
      entityType: "invoice",
      entityId: id,
      summary: `Invoice ${invoice.number} voided`,
      changes: { reason },
    });
    await recordOutbox(tx, {
      workspaceId: ctx.workspaceId,
      type: "invoice.voided",
      aggregateType: "invoice",
      aggregateId: id,
      payload: { invoiceId: id, number: invoice.number },
    });
  }, TX_OPTIONS);
}

export async function updateDueDate(ctx: WorkspaceContext, id: string, raw: unknown) {
  authorize(ctx, "invoices.edit_due_date");
  const { dueDate } = parseInput(z.object({ dueDate: calendarDate }), raw);
  await prisma.$transaction(async (tx) => {
    await lockInvoice(tx, ctx, id);
    const invoice = await tx.invoice.findFirstOrThrow({ where: { id, workspaceId: ctx.workspaceId } });
    if (invoice.status !== "ISSUED") throw new ConflictError("NOT_ISSUED", "Only issued invoices have an editable due date.");
    if (dueDate < fromDbDate(invoice.invoiceDate)) {
      throw new ValidationError("Due date cannot be before the invoice date.", { dueDate: "Must be on or after the invoice date" });
    }
    await tx.invoice.update({ where: { id }, data: { dueDate: toDbDate(dueDate), version: { increment: 1 } } });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "invoice.due_date_changed",
      entityType: "invoice",
      entityId: id,
      summary: `Due date of ${invoice.number} changed`,
      changes: { dueDate: [fromDbDate(invoice.dueDate), dueDate] },
    });
  }, TX_OPTIONS);
}

// ── Queries ────────────────────────────────────────────────────────────────

export type InvoiceListItem = {
  id: string;
  number: string | null;
  status: "DRAFT" | "ISSUED" | "VOID";
  displayStatus: InvoiceDisplayStatus;
  partiallyPaid: boolean;
  customerId: string;
  customerName: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  total: string;
  amountPaid: string;
  balanceDue: string;
};

const STATUS_FILTER: Record<InvoiceDisplayStatus, (today: string) => Prisma.Sql> = {
  DRAFT: () => Prisma.sql`i."status" = 'DRAFT'`,
  VOID: () => Prisma.sql`i."status" = 'VOID'`,
  PAID: () => Prisma.sql`i."status" = 'ISSUED' AND i."total" - COALESCE(a.paid, 0) <= 0`,
  OVERDUE: (today) =>
    Prisma.sql`i."status" = 'ISSUED' AND i."total" - COALESCE(a.paid, 0) > 0 AND i."dueDate" < ${today}::date`,
  PARTIALLY_PAID: (today) =>
    Prisma.sql`i."status" = 'ISSUED' AND COALESCE(a.paid, 0) > 0 AND i."total" - COALESCE(a.paid, 0) > 0 AND i."dueDate" >= ${today}::date`,
  PENDING: (today) =>
    Prisma.sql`i."status" = 'ISSUED' AND COALESCE(a.paid, 0) = 0 AND i."total" > 0 AND i."dueDate" >= ${today}::date`,
};

export async function listInvoices(
  ctx: WorkspaceContext,
  opts: { status?: InvoiceDisplayStatus; customerId?: string; q?: string; cursor?: string; limit?: number } = {},
): Promise<{ items: InvoiceListItem[]; nextCursor: string | null }> {
  authorize(ctx, "workspace.read");
  const today = todayInTimeZone(ctx.settings.timezone);
  const limit = Math.min(opts.limit ?? 50, 100);
  const conditions: Prisma.Sql[] = [Prisma.sql`i."workspaceId" = ${ctx.workspaceId}`];
  if (opts.status) conditions.push(STATUS_FILTER[opts.status](today));
  if (opts.customerId) conditions.push(Prisma.sql`i."customerId" = ${opts.customerId}::uuid`);
  if (opts.q?.trim()) {
    const like = `%${opts.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    conditions.push(Prisma.sql`(i."number" ILIKE ${like} OR c."displayName" ILIKE ${like})`);
  }
  if (opts.cursor) {
    const [cursorDate, cursorCreated, cursorId] = Buffer.from(opts.cursor, "base64url").toString().split("|");
    if (cursorDate && cursorCreated && cursorId) {
      conditions.push(
        Prisma.sql`(i."invoiceDate", i."createdAt", i."id") < (${cursorDate}::date, ${cursorCreated}::timestamptz, ${cursorId}::uuid)`,
      );
    }
  }
  const rows = await prisma.$queryRaw<
    {
      id: string;
      number: string | null;
      status: "DRAFT" | "ISSUED" | "VOID";
      customerId: string;
      customerName: string;
      invoiceDate: Date;
      dueDate: Date;
      createdAt: Date;
      currency: string;
      total: Prisma.Decimal;
      paid: Prisma.Decimal;
    }[]
  >`
    SELECT i."id", i."number", i."status", i."customerId", c."displayName" AS "customerName",
           i."invoiceDate", i."dueDate", i."createdAt", i."currency", i."total",
           COALESCE(a.paid, 0) AS "paid"
    FROM "invoice" i
    JOIN "customer" c ON c."id" = i."customerId" AND c."workspaceId" = i."workspaceId"
    LEFT JOIN (
      SELECT "invoiceId", SUM("amount") AS paid FROM "payment_allocation"
      WHERE "workspaceId" = ${ctx.workspaceId} AND "reversedAt" IS NULL GROUP BY "invoiceId"
    ) a ON a."invoiceId" = i."id"
    WHERE ${Prisma.join(conditions, " AND ")}
    ORDER BY i."invoiceDate" DESC, i."createdAt" DESC, i."id" DESC
    LIMIT ${limit + 1}`;

  const items = rows.slice(0, limit).map((r) => {
    const minorUnits = getCurrency(r.currency).minorUnits;
    const derived = deriveDisplayStatus({
      status: r.status,
      total: dec(r.total),
      amountPaid: dec(r.paid),
      dueDate: fromDbDate(r.dueDate),
      today,
    });
    return {
      id: r.id,
      number: r.number,
      status: r.status,
      displayStatus: derived.status,
      partiallyPaid: derived.partiallyPaid,
      customerId: r.customerId,
      customerName: r.customerName,
      invoiceDate: fromDbDate(r.invoiceDate),
      dueDate: fromDbDate(r.dueDate),
      currency: r.currency,
      total: dec(r.total, minorUnits),
      amountPaid: dec(r.paid, minorUnits),
      balanceDue: r.status === "ISSUED" ? dec(new Prisma.Decimal(r.total).minus(r.paid), minorUnits) : dec(0, minorUnits),
    };
  });
  const last = rows.length > limit ? rows[limit - 1] : undefined;
  const nextCursor = last
    ? Buffer.from(`${fromDbDate(last.invoiceDate)}|${last.createdAt.toISOString()}|${last.id}`).toString("base64url")
    : null;
  return { items, nextCursor };
}

export async function getInvoice(ctx: WorkspaceContext, id: string) {
  authorize(ctx, "workspace.read");
  const invoice = await prisma.invoice.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    include: {
      customer: true,
      lines: { orderBy: { position: "asc" }, include: { taxes: true } },
      taxTotals: { orderBy: { position: "asc" } },
      allocations: {
        orderBy: { createdAt: "asc" },
        include: { payment: { select: { id: true, paymentDate: true, method: true, reference: true, status: true } } },
      },
    },
  });
  if (!invoice) throw new NotFoundError("Invoice not found.");
  const minorUnits = getCurrency(invoice.currency).minorUnits;
  const paid = invoice.allocations
    .filter((a) => !a.reversedAt)
    .reduce((acc, a) => acc.plus(a.amount), new Prisma.Decimal(0));
  const derived = deriveDisplayStatus({
    status: invoice.status,
    total: dec(invoice.total),
    amountPaid: paid.toString(),
    dueDate: fromDbDate(invoice.dueDate),
    today: todayInTimeZone(ctx.settings.timezone),
  });
  return {
    invoice,
    minorUnits,
    amountPaid: paid.toFixed(minorUnits),
    balanceDue: invoice.status === "ISSUED" ? new Prisma.Decimal(invoice.total).minus(paid).toFixed(minorUnits) : (0).toFixed(minorUnits),
    displayStatus: derived.status,
    partiallyPaid: derived.partiallyPaid,
  };
}

/** Defaults for a new draft: dates, currency, profile texts. */
export async function getDraftDefaults(ctx: WorkspaceContext) {
  authorize(ctx, "invoices.write_draft");
  const profile = await prisma.businessProfile.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } });
  const today = todayInTimeZone(ctx.settings.timezone);
  return {
    invoiceDate: today,
    dueDate: addDays(today, profile.defaultPaymentTermsDays),
    currency: ctx.settings.defaultCurrency,
    terms: profile.defaultTerms ?? "",
    paymentInstructions: profile.defaultPaymentInstructions ?? "",
    notes: profile.defaultNotes ?? "",
    paymentTermsDays: profile.defaultPaymentTermsDays,
  };
}

export type ReceivablesRow = {
  currency: string;
  invoiced: string;
  collected: string;
  outstanding: string;
  overdue: string;
  unappliedCredit: string;
};

/**
 * Receivables per currency (INVOICE-009). Never summed across currencies.
 * invoiced: issued invoices dated in [from, to]; collected: recorded payments dated in [from, to];
 * outstanding/overdue: as of today; unapplied credit shown separately.
 */
export async function receivablesSummary(ctx: WorkspaceContext, from: string, to: string): Promise<ReceivablesRow[]> {
  authorize(ctx, "workspace.read");
  const today = todayInTimeZone(ctx.settings.timezone);
  const invoiceRows = await prisma.$queryRaw<
    { currency: string; invoiced: Prisma.Decimal; outstanding: Prisma.Decimal; overdue: Prisma.Decimal }[]
  >`
    SELECT i."currency",
      COALESCE(SUM(CASE WHEN i."invoiceDate" BETWEEN ${from}::date AND ${to}::date THEN i."total" END), 0) AS invoiced,
      COALESCE(SUM(i."total" - COALESCE(a.paid, 0)), 0) AS outstanding,
      COALESCE(SUM(CASE WHEN i."dueDate" < ${today}::date THEN i."total" - COALESCE(a.paid, 0) END), 0) AS overdue
    FROM "invoice" i
    LEFT JOIN (
      SELECT "invoiceId", SUM("amount") AS paid FROM "payment_allocation"
      WHERE "workspaceId" = ${ctx.workspaceId} AND "reversedAt" IS NULL GROUP BY "invoiceId"
    ) a ON a."invoiceId" = i."id"
    WHERE i."workspaceId" = ${ctx.workspaceId} AND i."status" = 'ISSUED'
    GROUP BY i."currency"`;
  const paymentRows = await prisma.$queryRaw<{ currency: string; collected: Prisma.Decimal; unapplied: Prisma.Decimal }[]>`
    SELECT p."currency",
      COALESCE(SUM(CASE WHEN p."paymentDate" BETWEEN ${from}::date AND ${to}::date THEN p."amount" END), 0) AS collected,
      COALESCE(SUM(p."amount" - COALESCE(a.allocated, 0)), 0) AS unapplied
    FROM "payment" p
    LEFT JOIN (
      SELECT "paymentId", SUM("amount") AS allocated FROM "payment_allocation"
      WHERE "workspaceId" = ${ctx.workspaceId} AND "reversedAt" IS NULL GROUP BY "paymentId"
    ) a ON a."paymentId" = p."id"
    WHERE p."workspaceId" = ${ctx.workspaceId} AND p."status" = 'RECORDED'
    GROUP BY p."currency"`;
  const currencies = new Set([...invoiceRows.map((r) => r.currency), ...paymentRows.map((r) => r.currency)]);
  return [...currencies].sort().map((currency) => {
    const minorUnits = getCurrency(currency).minorUnits;
    const inv = invoiceRows.find((r) => r.currency === currency);
    const pay = paymentRows.find((r) => r.currency === currency);
    return {
      currency,
      invoiced: dec(inv?.invoiced ?? 0, minorUnits),
      collected: dec(pay?.collected ?? 0, minorUnits),
      outstanding: dec(inv?.outstanding ?? 0, minorUnits),
      overdue: dec(inv?.overdue ?? 0, minorUnits),
      unappliedCredit: dec(pay?.unapplied ?? 0, minorUnits),
    };
  });
}
