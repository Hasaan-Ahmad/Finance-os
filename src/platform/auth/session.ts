// Server-side session helpers for pages, layouts and Server Actions.
import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getAuth } from "./auth";
import { loadWorkspaceContext, type WorkspaceContext } from "@/modules/workspace/context";

export const getSession = cache(async () => {
  return getAuth().api.getSession({ headers: await headers() });
});

export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return session.user;
}

/**
 * Resolve and verify the workspace for the current request (UI path).
 * Non-members get a 404, never a 403, so workspace existence is not revealed.
 */
export const requireWorkspace = cache(async (slug: string): Promise<WorkspaceContext> => {
  const user = await requireUser();
  const ctx = await loadWorkspaceContext(user.id, slug);
  if (!ctx) notFound();
  return ctx;
});
