"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/platform/auth/session";
import { runAction } from "@/platform/action";
import type { ActionResult } from "@/platform/errors";
import { formToObject } from "@/platform/validation";
import {
  allocateExistingPayment,
  openInvoicesForCustomer,
  recordPayment,
  reverseAllocation,
  voidPayment,
} from "@/modules/payments/service";

type Result = Promise<ActionResult<unknown>>;

export async function recordPaymentAction(slug: string, payload: Record<string, unknown>): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    const { paymentId } = await recordPayment(ctx, payload);
    revalidatePath(`/w/${slug}/payments`);
    revalidatePath(`/w/${slug}/invoices`);
    redirect(`/w/${slug}/payments/${paymentId}`);
  });
}

export async function loadOpenInvoicesAction(slug: string, customerId: string, currency: string) {
  const ctx = await requireWorkspace(slug);
  return openInvoicesForCustomer(ctx, customerId, currency);
}

export async function allocateCreditAction(slug: string, paymentId: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    const input = formToObject(formData);
    await allocateExistingPayment(ctx, paymentId, {
      allocations: [{ invoiceId: String(input.invoiceId ?? ""), amount: String(input.amount ?? "") }],
    });
    revalidatePath(`/w/${slug}/payments/${paymentId}`);
  }, "Credit applied.");
}

export async function reverseAllocationAction(slug: string, paymentId: string, allocationId: string, _prev: unknown): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await reverseAllocation(ctx, allocationId);
    revalidatePath(`/w/${slug}/payments/${paymentId}`);
  }, "Allocation reversed; the amount is now unapplied credit.");
}

export async function voidPaymentAction(slug: string, paymentId: string, _prev: unknown, formData: FormData): Result {
  return runAction(async () => {
    const ctx = await requireWorkspace(slug);
    await voidPayment(ctx, paymentId, formToObject(formData));
    revalidatePath(`/w/${slug}/payments/${paymentId}`);
  }, "Payment voided and its allocations reversed.");
}
