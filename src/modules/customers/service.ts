// Customers (CUSTOMER-001..004). All queries are scoped by ctx.workspaceId.
import { z } from "zod";
import { prisma } from "@/platform/db";
import { recordAudit } from "@/platform/audit";
import { ConflictError, DomainRuleError, NotFoundError } from "@/platform/errors";
import { currencyCode, optionalEmail, optionalText, parseInput, requiredText } from "@/platform/validation";
import { actorOf, authorize, type WorkspaceContext } from "@/modules/workspace/context";

export const customerInput = z.object({
  type: z.enum(["INDIVIDUAL", "COMPANY"]).default("COMPANY"),
  displayName: requiredText(200, "Name"),
  companyName: optionalText(200),
  email: optionalEmail,
  phone: optionalText(50),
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
  taxId: optionalText(100),
  defaultCurrency: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(currencyCode.optional()),
  notes: optionalText(5000),
});
export type CustomerInput = z.input<typeof customerInput>;

function toData(input: z.output<typeof customerInput>) {
  return {
    type: input.type,
    displayName: input.displayName,
    companyName: input.companyName ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    addressLine1: input.addressLine1 ?? null,
    addressLine2: input.addressLine2 ?? null,
    city: input.city ?? null,
    region: input.region ?? null,
    postalCode: input.postalCode ?? null,
    country: input.country ?? null,
    taxIdentifiers: input.taxId ? [{ label: "Tax ID", value: input.taxId }] : [],
    defaultCurrency: input.defaultCurrency ?? null,
    notes: input.notes ?? null,
  };
}

export async function listCustomers(
  ctx: WorkspaceContext,
  opts: { q?: string; archived?: boolean; take?: number } = {},
) {
  authorize(ctx, "workspace.read");
  const q = opts.q?.trim();
  return prisma.customer.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      archivedAt: opts.archived ? { not: null } : null,
      ...(q
        ? {
            OR: [
              { displayName: { contains: q, mode: "insensitive" } },
              { companyName: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
    take: Math.min(opts.take ?? 100, 500),
  });
}

export async function getCustomer(ctx: WorkspaceContext, id: string) {
  authorize(ctx, "workspace.read");
  const customer = await prisma.customer.findFirst({ where: { id, workspaceId: ctx.workspaceId } });
  if (!customer) throw new NotFoundError();
  return customer;
}

/** Possible duplicates by name or email (non-blocking warning, CUSTOMER-001). */
export async function findSimilarCustomers(ctx: WorkspaceContext, name: string, email?: string) {
  return prisma.customer.findMany({
    where: {
      workspaceId: ctx.workspaceId,
      OR: [
        { displayName: { equals: name.trim(), mode: "insensitive" } },
        ...(email ? [{ email: { equals: email.trim(), mode: "insensitive" as const } }] : []),
      ],
    },
    select: { id: true, displayName: true, email: true },
    take: 5,
  });
}

export async function createCustomer(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "customers.write");
  const input = parseInput(customerInput, raw);
  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.create({ data: { workspaceId: ctx.workspaceId, ...toData(input) } });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "customer.created",
      entityType: "customer",
      entityId: customer.id,
      summary: `Customer "${customer.displayName}" created`,
    });
    return customer;
  });
}

export async function updateCustomer(ctx: WorkspaceContext, id: string, expectedVersion: number, raw: unknown) {
  authorize(ctx, "customers.write");
  const input = parseInput(customerInput, raw);
  return prisma.$transaction(async (tx) => {
    const result = await tx.customer.updateMany({
      where: { id, workspaceId: ctx.workspaceId, version: expectedVersion },
      data: { ...toData(input), version: { increment: 1 } },
    });
    if (result.count === 0) {
      const exists = await tx.customer.findFirst({ where: { id, workspaceId: ctx.workspaceId }, select: { id: true } });
      if (!exists) throw new NotFoundError();
      throw new ConflictError("VERSION_CONFLICT", "This customer was changed by someone else. Reload to continue.");
    }
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "customer.updated",
      entityType: "customer",
      entityId: id,
      summary: `Customer "${input.displayName}" updated`,
    });
  });
}

export async function setCustomerArchived(ctx: WorkspaceContext, id: string, archived: boolean) {
  authorize(ctx, "customers.write");
  await prisma.$transaction(async (tx) => {
    const result = await tx.customer.updateMany({
      where: { id, workspaceId: ctx.workspaceId },
      data: { archivedAt: archived ? new Date() : null },
    });
    if (result.count === 0) throw new NotFoundError();
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: archived ? "customer.archived" : "customer.unarchived",
      entityType: "customer",
      entityId: id,
      summary: archived ? "Customer archived" : "Customer restored",
    });
  });
}

/** Hard delete only when unreferenced (CUSTOMER-003); otherwise archive. */
export async function deleteCustomer(ctx: WorkspaceContext, id: string) {
  authorize(ctx, "customers.delete");
  await prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({
      where: { id, workspaceId: ctx.workspaceId },
      select: { id: true, displayName: true, _count: { select: { invoices: true, payments: true } } },
    });
    if (!customer) throw new NotFoundError();
    if (customer._count.invoices > 0 || customer._count.payments > 0) {
      throw new DomainRuleError(
        "CUSTOMER_REFERENCED",
        "This customer has invoices or payments and can only be archived, not deleted.",
      );
    }
    await tx.customer.delete({ where: { id } });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "customer.deleted",
      entityType: "customer",
      entityId: id,
      summary: `Customer "${customer.displayName}" deleted`,
    });
  });
}
