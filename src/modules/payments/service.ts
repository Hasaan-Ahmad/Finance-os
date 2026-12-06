// Payments and allocations (PAYMENT-001..007). One transaction locks the target
// invoices (ascending id), re-reads balances and validates INV-13/INV-14.
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma, type Tx } from "@/platform/db";
import { recordAudit, recordOutbox } from "@/platform/audit";
import { isUniqueViolation } from "@/platform/action";
import { ConflictError, DomainRuleError, NotFoundError, ValidationError } from "@/platform/errors";
import { checkbox, calendarDate, currencyCode, decimalString, optionalText, parseInput, uuid } from "@/platform/validation";
import { getCurrency } from "@/shared/currencies";
import { fromDbDate, toDbDate, todayInTimeZone } from "@/shared/dates";
import { Decimal, hasValidPrecision } from "@/shared/money";
import { actorOf, authorize, type WorkspaceContext } from "@/modules/workspace/context";
import { validateAllocations, type LockedInvoice } from "./domain/allocation";

const TX_OPTIONS = { timeout: 15_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };

export const PAYMENT_METHODS = ["BANK_TRANSFER", "CASH", "CARD", "CHEQUE", "ONLINE", "OTHER"] as const;

export const paymentInput = z.object({
  customerId: uuid,
  amount: decimalString,
  currency: currencyCode,
  paymentDate: calendarDate,
  method: z.enum(PAYMENT_METHODS),
  reference: optionalText(200),
  notes: optionalText(2000),
  idempotencyKey: z.string().trim().min(8).max(255),
  confirmDuplicate: checkbox,
  allowFutureDate: checkbox,
  allocations: z.array(z.object({ invoiceId: uuid, amount: decimalString })).max(100).default([]),
});

function dec(value: Prisma.Decimal | string | number, places: number): string {
  return new Prisma.Decimal(typeof value === "object" ? value.toString() : String(value)).toFixed(places);
}

/** Lock invoices in ascending id order (deadlock-safe) and load their balances. */
async function lockInvoicesForAllocation(tx: Tx, ctx: WorkspaceContext, invoiceIds: string[]) {
  const ids = [...new Set(invoiceIds)].sort();
  if (ids.length === 0) return new Map<string, LockedInvoice>();
  await tx.$queryRaw`
    SELECT "id" FROM "invoice"
    WHERE "workspaceId" = ${ctx.workspaceId} AND "id" = ANY(${ids}::uuid[])
    ORDER BY "id" FOR UPDATE`;
  const invoices = await tx.invoice.findMany({
    where: { workspaceId: ctx.workspaceId, id: { in: ids } },
    select: { id: true, number: true, status: true, customerId: true, currency: true, total: true },
  });
  const sums = await tx.paymentAllocation.groupBy({
    by: ["invoiceId"],
    where: { workspaceId: ctx.workspaceId, invoiceId: { in: ids }, reversedAt: null },
    _sum: { amount: true },
  });
  const allocated = new Map(sums.map((s) => [s.invoiceId, s._sum.amount?.toString() ?? "0"]));
  return new Map(
    invoices.map((inv) => [
      inv.id,
      {
        id: inv.id,
        number: inv.number,
        status: inv.status,
        customerId: inv.customerId,
        currency: inv.currency,
        total: inv.total.toString(),
        allocated: allocated.get(inv.id) ?? "0",
      } satisfies LockedInvoice,
    ]),
  );
}

/** Balance transitions → outbox events for integrations (P1 delivery). */
async function emitInvoicePaymentEvents(
  tx: Tx,
  ctx: WorkspaceContext,
  before: Map<string, LockedInvoice>,
  paymentId: string,
  applied: { invoiceId: string; amount: string }[],
) {
  for (const { invoiceId, amount } of applied) {
    const inv = before.get(invoiceId)!;
    const balanceAfter = new Decimal(inv.total).minus(inv.allocated).minus(amount);
    const type = balanceAfter.lte(0) ? "invoice.paid" : "invoice.partially_paid";
    await recordOutbox(tx, {
      workspaceId: ctx.workspaceId,
      type,
      aggregateType: "invoice",
      aggregateId: invoiceId,
      payload: { invoiceId, number: inv.number, paymentId, amount, balanceDue: balanceAfter.toString(), currency: inv.currency },
    });
  }
}

export async function recordPayment(ctx: WorkspaceContext, raw: unknown): Promise<{ paymentId: string; replayed: boolean }> {
  authorize(ctx, "payments.record");
  const input = parseInput(paymentInput, raw);
  const { minorUnits } = getCurrency(input.currency);
  const amount = new Decimal(input.amount);
  if (amount.lte(0)) throw new ValidationError("Amount must be greater than zero.", { amount: "Must be greater than zero" });
  if (!hasValidPrecision(amount, minorUnits)) {
    throw new ValidationError(`${input.currency} amounts allow ${minorUnits} decimal places.`, {
      amount: `At most ${minorUnits} decimal places`,
    });
  }
  const today = todayInTimeZone(ctx.settings.timezone);
  if (input.paymentDate > today && !input.allowFutureDate) {
    throw new DomainRuleError("FUTURE_DATE", "The payment date is in the future. Confirm to record it anyway.", {
      paymentDate: "Date is in the future",
    });
  }

  // Idempotent replay (INV-17).
  const replay = await prisma.payment.findUnique({
    where: { workspaceId_idempotencyKey: { workspaceId: ctx.workspaceId, idempotencyKey: input.idempotencyKey } },
    select: { id: true },
  });
  if (replay) return { paymentId: replay.id, replayed: true };

  try {
    return await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findFirst({ where: { id: input.customerId, workspaceId: ctx.workspaceId } });
      if (!customer) throw new ValidationError("Customer not found.", { customerId: "Choose a customer" });

      // Soft duplicate warning (PAYMENT-004).
      if (!input.confirmDuplicate) {
        const similar = await tx.payment.findFirst({
          where: {
            workspaceId: ctx.workspaceId,
            customerId: input.customerId,
            currency: input.currency,
            amount: input.amount,
            paymentDate: toDbDate(input.paymentDate),
            reference: input.reference ?? null,
            status: "RECORDED",
          },
          select: { id: true, createdAt: true },
        });
        if (similar) {
          throw new DomainRuleError(
            "POSSIBLE_DUPLICATE",
            `This looks like a duplicate of a payment recorded on ${similar.createdAt.toISOString().slice(0, 10)}. Confirm to record it anyway.`,
          );
        }
      }

      const locked = await lockInvoicesForAllocation(tx, ctx, input.allocations.map((a) => a.invoiceId));
      const issues = validateAllocations(
        { amount: input.amount, currency: input.currency, customerId: input.customerId, minorUnits, alreadyAllocated: "0" },
        input.allocations,
        locked,
      );
      if (issues.length > 0) {
        throw new DomainRuleError(issues[0]!.code, issues.map((i) => i.message).join(" "));
      }

      const payment = await tx.payment.create({
        data: {
          workspaceId: ctx.workspaceId,
          customerId: input.customerId,
          amount: input.amount,
          currency: input.currency,
          paymentDate: toDbDate(input.paymentDate),
          method: input.method,
          reference: input.reference ?? null,
          notes: input.notes ?? null,
          idempotencyKey: input.idempotencyKey,
          createdById: ctx.userId,
        },
      });
      if (input.allocations.length) {
        await tx.paymentAllocation.createMany({
          data: input.allocations.map((a) => ({
            workspaceId: ctx.workspaceId,
            paymentId: payment.id,
            invoiceId: a.invoiceId,
            amount: a.amount,
            createdById: ctx.userId,
          })),
        });
      }
      await recordAudit(tx, {
        workspaceId: ctx.workspaceId,
        actor: actorOf(ctx),
        action: "payment.recorded",
        entityType: "payment",
        entityId: payment.id,
        summary: `Payment of ${input.currency} ${dec(input.amount, minorUnits)} recorded`,
        changes: { allocations: input.allocations.map((a) => ({ invoiceId: a.invoiceId, amount: a.amount })) },
      });
      await recordOutbox(tx, {
        workspaceId: ctx.workspaceId,
        type: "payment.recorded",
        aggregateType: "payment",
        aggregateId: payment.id,
        payload: { paymentId: payment.id, amount: input.amount, currency: input.currency, paymentDate: input.paymentDate },
      });
      await emitInvoicePaymentEvents(tx, ctx, locked, payment.id, input.allocations);
      return { paymentId: payment.id, replayed: false };
    }, TX_OPTIONS);
  } catch (error) {
    // Concurrent double submission with the same key: return the winner.
    if (isUniqueViolation(error)) {
      const winner = await prisma.payment.findUnique({
        where: { workspaceId_idempotencyKey: { workspaceId: ctx.workspaceId, idempotencyKey: input.idempotencyKey } },
        select: { id: true },
      });
      if (winner) return { paymentId: winner.id, replayed: true };
    }
    throw error;
  }
}

/** Apply unapplied credit of an existing payment to invoices (PAYMENT-005). */
export async function allocateExistingPayment(ctx: WorkspaceContext, paymentId: string, raw: unknown) {
  authorize(ctx, "payments.record");
  const { allocations } = parseInput(
    z.object({ allocations: z.array(z.object({ invoiceId: uuid, amount: decimalString })).min(1).max(100) }),
    raw,
  );
  await prisma.$transaction(async (tx) => {
    const locked = await lockInvoicesForAllocation(tx, ctx, allocations.map((a) => a.invoiceId));
    await tx.$queryRaw`SELECT "id" FROM "payment" WHERE "id" = ${paymentId}::uuid AND "workspaceId" = ${ctx.workspaceId} FOR UPDATE`;
    const payment = await tx.payment.findFirst({ where: { id: paymentId, workspaceId: ctx.workspaceId } });
    if (!payment) throw new NotFoundError("Payment not found.");
    if (payment.status !== "RECORDED") throw new ConflictError("PAYMENT_VOIDED", "Voided payments cannot be allocated.");
    const { minorUnits } = getCurrency(payment.currency);
    const already = await tx.paymentAllocation.aggregate({
      where: { paymentId, reversedAt: null },
      _sum: { amount: true },
    });
    const issues = validateAllocations(
      {
        amount: payment.amount.toString(),
        currency: payment.currency,
        customerId: payment.customerId,
        minorUnits,
        alreadyAllocated: already._sum.amount?.toString() ?? "0",
      },
      allocations,
      locked,
    );
    if (issues.length) throw new DomainRuleError(issues[0]!.code, issues.map((i) => i.message).join(" "));
    await tx.paymentAllocation.createMany({
      data: allocations.map((a) => ({
        workspaceId: ctx.workspaceId,
        paymentId,
        invoiceId: a.invoiceId,
        amount: a.amount,
        createdById: ctx.userId,
      })),
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "payment.allocated",
      entityType: "payment",
      entityId: paymentId,
      summary: "Unapplied credit allocated to invoices",
      changes: { allocations },
    });
    await emitInvoicePaymentEvents(tx, ctx, locked, paymentId, allocations);
  }, TX_OPTIONS);
}

/** Reverse one allocation; the amount becomes unapplied credit (PAYMENT-006.5). */
export async function reverseAllocation(ctx: WorkspaceContext, allocationId: string) {
  authorize(ctx, "payments.void");
  await prisma.$transaction(async (tx) => {
    const allocation = await tx.paymentAllocation.findFirst({ where: { id: allocationId, workspaceId: ctx.workspaceId } });
    if (!allocation) throw new NotFoundError("Allocation not found.");
    if (allocation.reversedAt) throw new ConflictError("ALREADY_REVERSED", "This allocation was already reversed.");
    await tx.$queryRaw`SELECT "id" FROM "invoice" WHERE "id" = ${allocation.invoiceId}::uuid FOR UPDATE`;
    await tx.paymentAllocation.update({
      where: { id: allocationId },
      data: { reversedAt: new Date(), reversedById: ctx.userId },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "payment.allocation_reversed",
      entityType: "payment_allocation",
      entityId: allocationId,
      summary: "Payment allocation reversed",
      changes: { invoiceId: allocation.invoiceId, amount: allocation.amount.toString() },
    });
  }, TX_OPTIONS);
}

/** Void a payment: reverse all active allocations in the same transaction (INV-28). */
export async function voidPayment(ctx: WorkspaceContext, paymentId: string, raw: unknown) {
  authorize(ctx, "payments.void");
  const { reason } = parseInput(z.object({ reason: z.string().trim().min(3, { error: "Give a reason (at least 3 characters)" }).max(500) }), raw);
  await prisma.$transaction(async (tx) => {
    const active = await tx.paymentAllocation.findMany({
      where: { paymentId, workspaceId: ctx.workspaceId, reversedAt: null },
      select: { invoiceId: true },
    });
    await lockInvoicesForAllocation(tx, ctx, active.map((a) => a.invoiceId));
    await tx.$queryRaw`SELECT "id" FROM "payment" WHERE "id" = ${paymentId}::uuid AND "workspaceId" = ${ctx.workspaceId} FOR UPDATE`;
    const payment = await tx.payment.findFirst({ where: { id: paymentId, workspaceId: ctx.workspaceId } });
    if (!payment) throw new NotFoundError("Payment not found.");
    if (payment.status === "VOIDED") throw new ConflictError("ALREADY_VOIDED", "This payment is already voided.");
    const now = new Date();
    await tx.paymentAllocation.updateMany({
      where: { paymentId, reversedAt: null },
      data: { reversedAt: now, reversedById: ctx.userId },
    });
    await tx.payment.update({
      where: { id: paymentId },
      data: { status: "VOIDED", voidedAt: now, voidedById: ctx.userId, voidReason: reason },
    });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "payment.voided",
      entityType: "payment",
      entityId: paymentId,
      summary: `Payment voided; ${active.length} allocation(s) reversed`,
      changes: { reason },
    });
    await recordOutbox(tx, {
      workspaceId: ctx.workspaceId,
      type: "payment.voided",
      aggregateType: "payment",
      aggregateId: paymentId,
      payload: { paymentId, reversedInvoiceIds: active.map((a) => a.invoiceId) },
    });
  }, TX_OPTIONS);
}

// ── Queries ────────────────────────────────────────────────────────────────

export async function listPayments(ctx: WorkspaceContext, opts: { customerId?: string; take?: number } = {}) {
  authorize(ctx, "workspace.read");
  const payments = await prisma.payment.findMany({
    where: { workspaceId: ctx.workspaceId, ...(opts.customerId ? { customerId: opts.customerId } : {}) },
    orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    take: Math.min(opts.take ?? 100, 500),
    include: {
      customer: { select: { displayName: true } },
      allocations: { where: { reversedAt: null }, select: { amount: true } },
    },
  });
  return payments.map((p) => {
    const { minorUnits } = getCurrency(p.currency);
    const allocated = p.allocations.reduce((acc, a) => acc.plus(a.amount), new Prisma.Decimal(0));
    return {
      id: p.id,
      customerId: p.customerId,
      customerName: p.customer.displayName,
      paymentDate: fromDbDate(p.paymentDate),
      method: p.method,
      reference: p.reference,
      currency: p.currency,
      amount: dec(p.amount, minorUnits),
      allocated: p.status === "VOIDED" ? dec(0, minorUnits) : allocated.toFixed(minorUnits),
      unapplied: p.status === "VOIDED" ? dec(0, minorUnits) : new Prisma.Decimal(p.amount).minus(allocated).toFixed(minorUnits),
      status: p.status,
    };
  });
}

export async function getPayment(ctx: WorkspaceContext, id: string) {
  authorize(ctx, "workspace.read");
  const payment = await prisma.payment.findFirst({
    where: { id, workspaceId: ctx.workspaceId },
    include: {
      customer: { select: { id: true, displayName: true } },
      allocations: {
        orderBy: { createdAt: "asc" },
        include: { invoice: { select: { id: true, number: true, total: true } } },
      },
    },
  });
  if (!payment) throw new NotFoundError("Payment not found.");
  const { minorUnits } = getCurrency(payment.currency);
  const allocated = payment.allocations
    .filter((a) => !a.reversedAt)
    .reduce((acc, a) => acc.plus(a.amount), new Prisma.Decimal(0));
  return {
    payment,
    minorUnits,
    allocated: allocated.toFixed(minorUnits),
    unapplied: payment.status === "VOIDED" ? dec(0, minorUnits) : new Prisma.Decimal(payment.amount).minus(allocated).toFixed(minorUnits),
  };
}

/** Open (issued, unpaid) invoices of a customer in a currency, oldest due first. */
export async function openInvoicesForCustomer(ctx: WorkspaceContext, customerId: string, currency?: string) {
  authorize(ctx, "workspace.read");
  const invoices = await prisma.invoice.findMany({
    where: { workspaceId: ctx.workspaceId, customerId, status: "ISSUED", ...(currency ? { currency } : {}) },
    orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    include: { allocations: { where: { reversedAt: null }, select: { amount: true } } },
  });
  return invoices
    .map((inv) => {
      const { minorUnits } = getCurrency(inv.currency);
      const paid = inv.allocations.reduce((acc, a) => acc.plus(a.amount), new Prisma.Decimal(0));
      const balance = new Prisma.Decimal(inv.total).minus(paid);
      return {
        id: inv.id,
        number: inv.number!,
        currency: inv.currency,
        dueDate: fromDbDate(inv.dueDate),
        total: dec(inv.total, minorUnits),
        balance: balance.toFixed(minorUnits),
        balanceIsPositive: balance.gt(0),
      };
    })
    .filter((inv) => inv.balanceIsPositive);
}
