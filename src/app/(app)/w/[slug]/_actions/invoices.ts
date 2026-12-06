"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/platform/auth/session";
import { runAction } from "@/platform/action";
import type { ActionResult } from "@/platform/errors";
import { formToObject } from "@/platform/validation";
import {
  createDraft,
  deleteDraft,
  issueInvoice,
  updateDraft,
  updateDueDate,
  voidInvoice,
  type DraftInput,
} from "@/modules/invoicing/service";

type Result = Promise<ActionResult<unknown>>;

/** The invoice editor submits a JSON payload (validated server-side; totals are recomputed). */
export async function saveDraftAction(
  slug: string,
  invoiceId: string | null,
  version: number,
  payload: DraftInput,
  issueAfterSave: boolean,
): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    let id = invoiceId;
    let nextVersion = version;
    if (id) {
      await updateDraft(ctx, id, version, payload);
      nextVersion = version + 1;
    } else {
      id = await createDraft(ctx, payload);
      nextVersion = 0;
    }
    if (issueAfterSave) {
      await issueInvoice(ctx, id, nextVersion);
    }
    revalidatePath(`/w/${slug}/invoices`);
    redirect(`/w/${slug}/invoices/${id}`);
  });
}

export async function issueInvoiceAction(slug: string, id: string, version: number, _prev: unknown): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    const result = await issueInvoice(ctx, id, version);
    revalidatePath(`/w/${slug}/invoices/${id}`);
    return result;
  }, "Invoice issued.");
}

export async function deleteDraftAction(slug: string, id: string, _prev: unknown): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await deleteDraft(ctx, id);
    revalidatePath(`/w/${slug}/invoices`);
    redirect(`/w/${slug}/invoices`);
  });
}

export async function voidInvoiceAction(slug: string, id: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await voidInvoice(ctx, id, formToObject(formData));
    revalidatePath(`/w/${slug}/invoices/${id}`);
  }, "Invoice voided. Its number will not be reused.");
}

export async function updateDueDateAction(slug: string, id: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await updateDueDate(ctx, id, formToObject(formData));
    revalidatePath(`/w/${slug}/invoices/${id}`);
  }, "Due date updated.");
}
