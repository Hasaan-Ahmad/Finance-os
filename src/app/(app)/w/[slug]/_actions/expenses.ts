"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/platform/auth/session";
import { runAction } from "@/platform/action";
import type { ActionResult } from "@/platform/errors";
import { formToObject } from "@/platform/validation";
import { createExpense, setExpenseDeleted, suggestForExpense, updateExpense } from "@/modules/expenses/service";
import { upsertBudget } from "@/modules/budgets/service";

type Result = Promise<ActionResult<unknown>>;

export async function createExpenseAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await createExpense(ctx, formToObject(formData));
    revalidatePath(`/w/${slug}/expenses`);
    redirect(`/w/${slug}/expenses`);
  });
}

export async function updateExpenseAction(slug: string, id: string, version: number, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await updateExpense(ctx, id, version, formToObject(formData));
    revalidatePath(`/w/${slug}/expenses`);
    redirect(`/w/${slug}/expenses`);
  });
}

export async function deleteExpenseAction(slug: string, id: string, deleted: boolean): Promise<void> {
  const ctx = await requireWorkspace(slug);
  await setExpenseDeleted(ctx, id, deleted);
  revalidatePath(`/w/${slug}/expenses`);
}

export async function suggestCategoryAction(slug: string, payee: string, description: string) {
  const ctx = await requireWorkspace(slug);
  return suggestForExpense(ctx, payee, description);
}

export async function upsertBudgetAction(slug: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await upsertBudget(ctx, formToObject(formData));
    revalidatePath(`/w/${slug}/budgets`);
  }, "Budget saved.");
}
