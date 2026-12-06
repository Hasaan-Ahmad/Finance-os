// Workspace context resolution (Architecture §12.2). The ONLY way to obtain
// tenant-scoped access: workspace id comes from a verified membership, never
// from client input alone. Non-members get "not found".
import type { RoundingMode } from "@/shared/money";
import { prisma } from "@/platform/db";
import { AuthorizationError, NotFoundError } from "@/platform/errors";
import { type Permission, type Role, isRole, permissionsFor } from "@/platform/authz/permissions";

export type WorkspaceContext = {
  workspaceId: string;
  slug: string;
  name: string;
  userId: string;
  role: Role;
  permissions: ReadonlySet<Permission>;
  settings: {
    kind: "PERSONAL" | "BUSINESS";
    timezone: string;
    defaultCurrency: string;
    roundingMode: RoundingMode;
    locale: string;
  };
};

export async function loadWorkspaceContext(userId: string, slug: string): Promise<WorkspaceContext | null> {
  const org = await prisma.organization.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      settings: true,
      members: { where: { userId }, select: { role: true }, take: 1 },
    },
  });
  const membership = org?.members[0];
  if (!org || !membership || !org.settings || !isRole(membership.role)) return null;
  return {
    workspaceId: org.id,
    slug: org.slug,
    name: org.name,
    userId,
    role: membership.role,
    permissions: permissionsFor(membership.role),
    settings: {
      kind: org.settings.kind,
      timezone: org.settings.timezone,
      defaultCurrency: org.settings.defaultCurrency,
      roundingMode: org.settings.roundingMode,
      locale: org.settings.locale,
    },
  };
}

export function can(ctx: WorkspaceContext, permission: Permission): boolean {
  return ctx.permissions.has(permission);
}

export function authorize(ctx: WorkspaceContext, permission: Permission, message?: string): void {
  if (!ctx.permissions.has(permission)) throw new AuthorizationError(message);
}

export function actorOf(ctx: WorkspaceContext) {
  return { type: "USER" as const, id: ctx.userId };
}

export { NotFoundError };
