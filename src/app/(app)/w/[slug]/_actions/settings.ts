"use server";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/platform/auth/session";
import { runAction } from "@/platform/action";
import type { ActionResult } from "@/platform/errors";
import { formToObject } from "@/platform/validation";
import { todayInTimeZone } from "@/shared/dates";
import {
  createTaxRate,
  setNextNumber,
  setTaxRateArchived,
  updateBusinessProfile,
  updateNumbering,
  updateWorkspaceSettings,
} from "@/modules/settings/service";
import { createAccount, createCategory, createRule, deleteRule, setAccountArchived, setCategoryArchived } from "@/modules/expenses/service";
import { changeMemberRole, inviteMember, removeMember, revokeInvitation } from "@/modules/members/service";

type Result = Promise<ActionResult<unknown>>;

const done = (slug: string, path: string) => revalidatePath(`/w/${slug}/settings${path}`);

export async function updateSettingsAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await updateWorkspaceSettings(ctx, formToObject(formData));
    revalidatePath(`/w/${slug}`, "layout");
  }, "Settings saved.");
}

export async function updateProfileAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await updateBusinessProfile(ctx, formToObject(formData));
    done(slug, "/profile");
  }, "Business profile saved. Issued invoices keep their original details.");
}

export async function createTaxRateAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await createTaxRate(ctx, formToObject(formData));
    done(slug, "/taxes");
  }, "Tax rate added.");
}

export async function archiveTaxRateAction(slug: string, id: string, archived: boolean): Promise<void> {
  const ctx = await requireWorkspace(slug);
  await setTaxRateArchived(ctx, id, archived);
  done(slug, "/taxes");
}

export async function updateNumberingAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await updateNumbering(ctx, formToObject(formData));
    done(slug, "/numbering");
  }, "Numbering saved. Existing invoice numbers do not change.");
}

export async function setNextNumberAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await setNextNumber(ctx, formToObject(formData), todayInTimeZone(ctx.settings.timezone));
    done(slug, "/numbering");
  }, "Next number updated.");
}

export async function createCategoryAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await createCategory(ctx, formToObject(formData));
    done(slug, "/categories");
  }, "Category added.");
}

export async function archiveCategoryAction(slug: string, id: string, archived: boolean): Promise<void> {
  const ctx = await requireWorkspace(slug);
  await setCategoryArchived(ctx, id, archived);
  done(slug, "/categories");
}

export async function createRuleAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await createRule(ctx, formToObject(formData));
    done(slug, "/categories");
  }, "Rule added.");
}

export async function deleteRuleAction(slug: string, id: string): Promise<void> {
  const ctx = await requireWorkspace(slug);
  await deleteRule(ctx, id);
  done(slug, "/categories");
}

export async function createAccountAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await createAccount(ctx, formToObject(formData));
    done(slug, "/accounts");
  }, "Account added.");
}

export async function archiveAccountAction(slug: string, id: string, archived: boolean): Promise<void> {
  const ctx = await requireWorkspace(slug);
  await setAccountArchived(ctx, id, archived);
  done(slug, "/accounts");
}

export async function inviteMemberAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    const invitation = await inviteMember(ctx, formToObject(formData));
    done(slug, "/members");
    return invitation;
  }, "Invitation created. It expires in 48 hours.");
}

export async function revokeInvitationAction(slug: string, id: string): Promise<void> {
  const ctx = await requireWorkspace(slug);
  await revokeInvitation(ctx, id);
  done(slug, "/members");
}

export async function changeRoleAction(slug: string, memberId: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await changeMemberRole(ctx, memberId, formToObject(formData));
    done(slug, "/members");
  }, "Role updated.");
}

export async function removeMemberAction(slug: string, memberId: string, _prev: unknown): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await removeMember(ctx, memberId);
    done(slug, "/members");
  }, "Member removed.");
}
