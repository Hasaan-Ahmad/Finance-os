import { describe, expect, it } from "vitest";
import { canChangeRole, invitableRoles, permissionsFor } from "./permissions";

describe("permission catalog", () => {
  it("viewer is read-only", () => {
    const viewer = permissionsFor("viewer");
    expect(viewer.has("workspace.read")).toBe(true);
    expect(viewer.has("invoices.write_draft")).toBe(false);
    expect(viewer.has("payments.record")).toBe(false);
  });

  it("members issue but cannot void (Admin+ only)", () => {
    const member = permissionsFor("member");
    expect(member.has("invoices.issue")).toBe(true);
    expect(member.has("invoices.void")).toBe(false);
    expect(member.has("payments.void")).toBe(false);
    expect(permissionsFor("admin").has("invoices.void")).toBe(true);
  });

  it("unknown roles get no permissions", () => {
    expect(permissionsFor("superuser").size).toBe(0);
  });
});

describe("canChangeRole (INV-22, INV-24)", () => {
  const base = { actorUserId: "a", targetUserId: "b" };
  it("nobody changes their own role", () => {
    expect(canChangeRole({ ...base, targetUserId: "a", actorRole: "owner", targetCurrentRole: "owner", newRole: "admin" })).toMatch(/own role/);
  });
  it("admins cannot touch owners or create owners", () => {
    expect(canChangeRole({ ...base, actorRole: "admin", targetCurrentRole: "owner", newRole: "admin" })).toMatch(/Only owners/);
    expect(canChangeRole({ ...base, actorRole: "admin", targetCurrentRole: "member", newRole: "owner" })).toMatch(/Only owners/);
  });
  it("admins can promote a member to admin", () => {
    expect(canChangeRole({ ...base, actorRole: "admin", targetCurrentRole: "member", newRole: "admin" })).toBeNull();
  });
  it("members cannot change roles", () => {
    expect(canChangeRole({ ...base, actorRole: "member", targetCurrentRole: "viewer", newRole: "member" })).toMatch(/permission/);
  });
  it("invitable roles respect rank", () => {
    expect(invitableRoles("admin")).not.toContain("owner");
    expect(invitableRoles("member")).toEqual([]);
  });
});
