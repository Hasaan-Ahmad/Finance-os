// Wrapper for Server Actions: maps typed errors to form results and lets
// Next.js control-flow errors (redirect/notFound) through.
import { unstable_rethrow } from "next/navigation";
import { toActionError, type ActionResult } from "./errors";

export async function runAction<T>(fn: () => Promise<T>, message?: string): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data, message };
  } catch (error) {
    unstable_rethrow(error);
    return toActionError(error);
  }
}

/** Prisma unique-constraint violation. */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
}
