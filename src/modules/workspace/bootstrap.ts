// Workspace creation with seeds (WORKSPACE-001/002). Runs in one transaction.
import { randomUUID } from "node:crypto";
import { prisma, type Tx } from "@/platform/db";
import { recordAudit } from "@/platform/audit";
import { isSupportedCurrency } from "@/shared/currencies";
import { isValidTimeZone } from "@/shared/dates";
import { ValidationError } from "@/platform/errors";

export const DEFAULT_CATEGORIES = [
  "Uncategorized",
  "Software",
  "Subscriptions",
  "Office",
  "Travel",
  "Meals",
  "Utilities",
  "Rent",
  "Professional services",
  "Marketing",
  "Bank fees",
  "Taxes",
  "Other",
] as const;

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;
const RESERVED_SLUGS = new Set(["api", "new", "settings", "admin", "auth", "sign-in", "sign-up", "w"]);

export function slugify(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base.length >= 3 ? base : `workspace-${base}`.replace(/-+$/, "");
}

async function uniqueSlug(tx: Tx, desired: string): Promise<string> {
  let candidate = desired;
  for (let attempt = 0; attempt < 20; attempt++) {
    const taken = RESERVED_SLUGS.has(candidate) || (await tx.organization.findUnique({ where: { slug: candidate } }));
    if (!taken) return candidate;
    candidate = `${desired.slice(0, 40)}-${randomUUID().slice(0, 6)}`;
  }
  throw new Error("Could not allocate a workspace URL");
}

export type CreateWorkspaceInput = {
  name: string;
  slug?: string;
  ownerUserId: string;
  kind: "PERSONAL" | "BUSINESS";
  defaultCurrency: string;
  timezone: string;
};

export async function createWorkspaceInTx(tx: Tx, input: CreateWorkspaceInput) {
  const name = input.name.trim();
  if (name.length < 1 || name.length > 100) throw new ValidationError("Name must be 1–100 characters", { name: "Required" });
  if (!isSupportedCurrency(input.defaultCurrency)) {
    throw new ValidationError("Unsupported currency", { defaultCurrency: "Choose a supported currency" });
  }
  const timezone = isValidTimeZone(input.timezone) ? input.timezone : "UTC";

  let slug: string;
  if (input.slug) {
    if (!SLUG_PATTERN.test(input.slug) || RESERVED_SLUGS.has(input.slug)) {
      throw new ValidationError("Invalid URL", { slug: "Use 3–48 lowercase letters, digits or dashes" });
    }
    if (await tx.organization.findUnique({ where: { slug: input.slug } })) {
      throw new ValidationError("URL already taken", { slug: "This URL is already taken" });
    }
    slug = input.slug;
  } else {
    slug = await uniqueSlug(tx, slugify(name));
  }

  const workspaceId = randomUUID();
  const now = new Date();
  await tx.organization.create({
    data: {
      id: workspaceId,
      name,
      slug,
      createdAt: now,
      metadata: JSON.stringify({ kind: input.kind.toLowerCase() }),
    },
  });
  await tx.member.create({
    data: { id: randomUUID(), organizationId: workspaceId, userId: input.ownerUserId, role: "owner", createdAt: now },
  });
  await tx.workspaceSettings.create({
    data: { workspaceId, kind: input.kind, timezone, defaultCurrency: input.defaultCurrency },
  });
  await tx.businessProfile.create({ data: { workspaceId, displayName: input.kind === "BUSINESS" ? name : null } });
  await tx.invoiceNumberSeries.create({
    data: { workspaceId, prefix: "INV", includeYear: true, separator: "-", padding: 3, isDefault: true },
  });
  await tx.expenseCategory.createMany({
    data: DEFAULT_CATEGORIES.map((category, position) => ({
      workspaceId,
      name: category,
      nameKey: category.toLowerCase(),
      isSystem: category === "Uncategorized",
      position,
    })),
  });
  await recordAudit(tx, {
    workspaceId,
    actor: { type: "USER", id: input.ownerUserId },
    action: "workspace.created",
    entityType: "workspace",
    entityId: workspaceId,
    summary: `Workspace "${name}" created`,
  });
  return { workspaceId, slug };
}

export async function createWorkspace(input: CreateWorkspaceInput) {
  return prisma.$transaction((tx) => createWorkspaceInTx(tx, input));
}
