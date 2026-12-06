// Members, roles, invitations (WORKSPACE-004/005) and the audit log (AUDIT-001).
import { headers } from "next/headers";
import { z } from "zod";
import { prisma } from "@/platform/db";
import { recordAudit } from "@/platform/audit";
import { AuthorizationError, DomainRuleError, NotFoundError, ValidationError } from "@/platform/errors";
import { parseInput } from "@/platform/validation";
import { canChangeRole, invitableRoles, isRole, type Role } from "@/platform/authz/permissions";
import { getAuth } from "@/platform/auth/auth";
import { getConfig } from "@/platform/config";
import { actorOf, authorize, type WorkspaceContext } from "@/modules/workspace/context";

export async function listMembers(ctx: WorkspaceContext) {
  authorize(ctx, "workspace.read");
  const [members, invitations] = await Promise.all([
    prisma.member.findMany({
      where: { organizationId: ctx.workspaceId },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    ctx.permissions.has("members.invite")
      ? prisma.invitation.findMany({
          where: { organizationId: ctx.workspaceId, status: "pending" },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
  ]);
  const appUrl = getConfig().APP_URL;
  return {
    members,
    invitations: invitations.map((i) => ({
      ...i,
      expired: i.expiresAt < new Date(),
      link: `${appUrl}/accept-invitation/${i.id}`,
    })),
  };
}

const inviteInput = z.object({
  email: z.email({ error: "Enter a valid email" }).transform((v) => v.trim().toLowerCase()),
  role: z.enum(["owner", "admin", "member", "viewer"]),
});

export async function inviteMember(ctx: WorkspaceContext, raw: unknown) {
  authorize(ctx, "members.invite");
  const input = parseInput(inviteInput, raw);
  if (!invitableRoles(ctx.role).includes(input.role)) {
    throw new AuthorizationError("You cannot invite someone with a role higher than your own.");
  }
  const existing = await prisma.member.findFirst({
    where: { organizationId: ctx.workspaceId, user: { email: input.email } },
  });
  if (existing) throw new ValidationError("Already a member.", { email: "This person is already a member" });

  // Better Auth handles single-use, expiry (48 h) and email binding.
  const invitation = await getAuth().api.createInvitation({
    headers: await headers(),
    body: { email: input.email, role: input.role, organizationId: ctx.workspaceId, resend: true },
  });
  await prisma.$transaction((tx) =>
    recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "invitation.created",
      entityType: "invitation",
      entityId: invitation.id,
      summary: `Invited ${input.email} as ${input.role}`,
    }),
  );
  return { id: invitation.id, link: `${getConfig().APP_URL}/accept-invitation/${invitation.id}` };
}

export async function revokeInvitation(ctx: WorkspaceContext, invitationId: string) {
  authorize(ctx, "members.invite");
  await prisma.$transaction(async (tx) => {
    const result = await tx.invitation.updateMany({
      where: { id: invitationId, organizationId: ctx.workspaceId, status: "pending" },
      data: { status: "canceled" },
    });
    if (result.count === 0) throw new NotFoundError("Invitation not found.");
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "invitation.revoked",
      entityType: "invitation",
      entityId: invitationId,
      summary: "Invitation revoked",
    });
  });
}

export async function changeMemberRole(ctx: WorkspaceContext, memberId: string, raw: unknown) {
  const { role } = parseInput(z.object({ role: z.enum(["owner", "admin", "member", "viewer"]) }), raw);
  await prisma.$transaction(async (tx) => {
    const target = await tx.member.findFirst({ where: { id: memberId, organizationId: ctx.workspaceId } });
    if (!target || !isRole(target.role)) throw new NotFoundError("Member not found.");
    const problem = canChangeRole({
      actorRole: ctx.role,
      actorUserId: ctx.userId,
      targetUserId: target.userId,
      targetCurrentRole: target.role,
      newRole: role,
    });
    if (problem) throw new AuthorizationError(problem);
    if (target.role === "owner" && role !== "owner") {
      const owners = await tx.member.count({ where: { organizationId: ctx.workspaceId, role: "owner" } });
      if (owners <= 1) throw new DomainRuleError("LAST_OWNER", "A workspace must always have at least one owner.");
    }
    await tx.member.update({ where: { id: memberId }, data: { role } });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: "member.role_changed",
      entityType: "member",
      entityId: memberId,
      summary: `Role changed from ${target.role} to ${role}`,
      changes: { role: [target.role, role] },
    });
  });
}

export async function removeMember(ctx: WorkspaceContext, memberId: string) {
  await prisma.$transaction(async (tx) => {
    const target = await tx.member.findFirst({ where: { id: memberId, organizationId: ctx.workspaceId } });
    if (!target || !isRole(target.role)) throw new NotFoundError("Member not found.");
    const leaving = target.userId === ctx.userId;
    if (!leaving) {
      authorize(ctx, "members.remove");
      if (target.role === "owner" && ctx.role !== "owner") throw new AuthorizationError("Only owners can remove owners.");
    }
    if (target.role === "owner") {
      const owners = await tx.member.count({ where: { organizationId: ctx.workspaceId, role: "owner" } });
      if (owners <= 1) throw new DomainRuleError("LAST_OWNER", "The last owner cannot leave or be removed.");
    }
    await tx.member.delete({ where: { id: memberId } });
    await recordAudit(tx, {
      workspaceId: ctx.workspaceId,
      actor: actorOf(ctx),
      action: leaving ? "member.left" : "member.removed",
      entityType: "member",
      entityId: memberId,
      summary: leaving ? "Member left the workspace" : `Member removed (${target.role as Role})`,
    });
  });
}

export async function listAuditEvents(ctx: WorkspaceContext, opts: { take?: number; action?: string } = {}) {
  authorize(ctx, "audit.read");
  return prisma.auditEvent.findMany({
    where: { workspaceId: ctx.workspaceId, ...(opts.action ? { action: { startsWith: opts.action } } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(opts.take ?? 100, 500),
  });
}

/** Display names for audit actors. */
export async function userNames(ids: string[]) {
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}
