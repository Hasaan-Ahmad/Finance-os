"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/platform/auth/session";
import { runAction } from "@/platform/action";
import type { ActionResult } from "@/platform/errors";
import { formToObject } from "@/platform/validation";
import {
  createCustomer,
  deleteCustomer,
  setCustomerArchived,
  updateCustomer,
} from "@/modules/customers/service";

type Result = Promise<ActionResult<unknown>>;

export async function createCustomerAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    const customer = await createCustomer(ctx, formToObject(formData));
    revalidatePath(`/w/${slug}/customers`);
    const returnTo = formData.get("returnTo");
    redirect(typeof returnTo === "string" && returnTo.startsWith(`/w/${slug}/`) ? `${returnTo}?customerId=${customer.id}` : `/w/${slug}/customers/${customer.id}`);
  });
}

export async function updateCustomerAction(slug: string, id: string, version: number, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await updateCustomer(ctx, id, version, formToObject(formData));
    revalidatePath(`/w/${slug}/customers/${id}`);
  }, "Customer saved.");
}

export async function archiveCustomerAction(slug: string, id: string, archived: boolean): Promise<void> {
  const ctx = await requireWorkspace(slug);
  await setCustomerArchived(ctx, id, archived);
  revalidatePath(`/w/${slug}/customers/${id}`);
}

export async function deleteCustomerAction(slug: string, id: string, _prev: unknown): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await deleteCustomer(ctx, id);
    redirect(`/w/${slug}/customers`);
  });
}
