"use server";
import { redirect } from "next/navigation";
import { requireUser } from "@/platform/auth/session";
import { runAction } from "@/platform/action";
import type { ActionResult } from "@/platform/errors";
import { formToObject } from "@/platform/validation";
import { createWorkspace } from "@/modules/workspace/bootstrap";

export async function createWorkspaceAction(_prev: unknown, formData: FormData): Promise<ActionResult<unknown>> {
  return runAction(async () => {
    const user = await requireUser();
    const input = formToObject(formData);
    const { slug } = await createWorkspace({
      name: String(input.name ?? ""),
      ownerUserId: user.id,
      kind: "BUSINESS",
      defaultCurrency: String(input.defaultCurrency ?? "USD"),
      timezone: String(input.timezone ?? "UTC"),
    });
    redirect(`/w/${slug}/settings/profile`);
  });
}
