// Permission catalog — single source of truth (Architecture §21.3).
// Role checks are never scattered; use `can()` / `authorize()`.

export const ROLES = ["owner", "admin", "member", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "workspace.read",
  "workspace.settings.update",
  "workspace.delete",
  "workspace.transfer_ownership",
  "members.invite",
  "members.update_role",
  "members.remove",
  "members.manage_owners",
  "business_profile.update",
  "numbering.configure",
  "taxes.configure",
  "customers.write",
  "customers.delete",
  "invoices.write_draft",
  "invoices.issue",
  "invoices.void",
  "invoices.edit_due_date",
  "payments.record",
  "payments.void",
  "expenses.write",
  "categories.manage",
  "rules.manage",
  "accounts.manage",
  "imports.run",
  "imports.revert",
  "budgets.manage",
  "exports.run",
  "data_export.full",
  "integrations.manage",
  "ai.configure",
  "audit.read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const VIEWER: Permission[] = ["workspace.read", "exports.run"];

const MEMBER: Permission[] = [
  ...VIEWER,
  "customers.write",
  "invoices.write_draft",
  "invoices.issue",
  "payments.record",
  "expenses.write",
  "categories.manage",
  "rules.manage",
  "accounts.manage",
  "imports.run",
  "budgets.manage",
];

const ADMIN: Permission[] = [
  ...MEMBER,
  "workspace.settings.update",
  "members.invite",
  "members.update_role",
  "members.remove",
  "business_profile.update",
  "numbering.configure",
  "taxes.configure",
  "customers.delete",
  "invoices.void",
  "invoices.edit_due_date",
  "payments.void",
  "imports.revert",
  "data_export.full",
  "integrations.manage",
  "ai.configure",
  "audit.read",
];

const OWNER: Permission[] = [...ADMIN, "workspace.delete", "workspace.transfer_ownership", "members.manage_owners"];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  owner: new Set(OWNER),
  admin: new Set(ADMIN),
  member: new Set(MEMBER),
  viewer: new Set(VIEWER),
};

export const ROLE_RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function permissionsFor(role: string): ReadonlySet<Permission> {
  return isRole(role) ? ROLE_PERMISSIONS[role] : new Set();
}

/**
 * INV-22/INV-24: nobody changes their own role; nobody grants or modifies a
 * role above their own; only owners touch owners.
 */
export function canChangeRole(params: {
  actorRole: Role;
  actorUserId: string;
  targetUserId: string;
  targetCurrentRole: Role;
  newRole: Role;
}): string | null {
  const { actorRole, actorUserId, targetUserId, targetCurrentRole, newRole } = params;
  if (actorUserId === targetUserId) return "You cannot change your own role.";
  if (!ROLE_PERMISSIONS[actorRole].has("members.update_role")) return "You don't have permission to change roles.";
  if ((targetCurrentRole === "owner" || newRole === "owner") && actorRole !== "owner") {
    return "Only owners can grant or change the owner role.";
  }
  if (ROLE_RANK[newRole] > ROLE_RANK[actorRole]) return "You cannot grant a role higher than your own.";
  return null;
}

/** Roles an actor may assign in an invitation. */
export function invitableRoles(actorRole: Role): Role[] {
  if (actorRole === "owner") return ["owner", "admin", "member", "viewer"];
  if (actorRole === "admin") return ["admin", "member", "viewer"];
  return [];
}
