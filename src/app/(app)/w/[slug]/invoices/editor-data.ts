import { prisma } from "@/platform/db";
import { formatAddress, taxIdsOf } from "@/modules/invoicing/document";
import type { WorkspaceContext } from "@/modules/workspace/context";

/** Data the invoice editor needs (customers, tax rates, business identity). */
export async function loadEditorData(ctx: WorkspaceContext, includeTaxIds: string[] = []) {
  const [customers, taxRates, profile] = await Promise.all([
    prisma.customer.findMany({
      where: { workspaceId: ctx.workspaceId, archivedAt: null },
      orderBy: { displayName: "asc" },
      take: 1000,
    }),
    prisma.taxRate.findMany({
      where: { workspaceId: ctx.workspaceId, OR: [{ archivedAt: null }, { id: { in: includeTaxIds } }] },
      orderBy: { name: "asc" },
    }),
    prisma.businessProfile.findUniqueOrThrow({ where: { workspaceId: ctx.workspaceId } }),
  ]);
  return {
    customers: customers.map((c) => ({
      id: c.id,
      displayName: c.displayName,
      companyName: c.companyName,
      email: c.email,
      phone: c.phone,
      addressLine1: c.addressLine1,
      addressLine2: c.addressLine2,
      city: c.city,
      region: c.region,
      postalCode: c.postalCode,
      country: c.country,
      taxIdentifiers: c.taxIdentifiers,
      defaultCurrency: c.defaultCurrency,
    })),
    taxRates: taxRates.map((t) => ({ id: t.id, name: t.name, ratePercent: t.ratePercent.toString() })),
    business: {
      name: profile.displayName || profile.legalName || ctx.name,
      legalName: profile.legalName,
      addressLines: formatAddress(profile),
      email: profile.email,
      phone: profile.phone,
      website: profile.website,
      taxIds: taxIdsOf(profile.taxIdentifiers),
    },
    profileComplete: !!profile.legalName,
  };
}
