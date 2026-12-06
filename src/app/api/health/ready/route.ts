// Readiness (OPS-001): database reachable, migrations applied, storage writable,
// worker heartbeat fresh (stale worker = degraded, not failed).
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/platform/db";

export const dynamic = "force-dynamic";

async function check<T>(fn: () => Promise<T>, timeoutMs = 2000): Promise<T> {
  return Promise.race([fn(), new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), timeoutMs))]);
}

export async function GET() {
  const checks: Record<string, "ok" | "degraded" | "failed"> = {};
  try {
    await check(() => prisma.$queryRaw`SELECT 1`);
    checks.database = "ok";
  } catch {
    checks.database = "failed";
  }
  if (checks.database === "ok") {
    try {
      const pending = await check(() =>
        prisma.$queryRaw<{ count: bigint }[]>`
          SELECT COUNT(*)::bigint AS count FROM "_prisma_migrations" WHERE "finished_at" IS NULL AND "rolled_back_at" IS NULL`,
      );
      checks.migrations = Number(pending[0]?.count ?? 0) === 0 ? "ok" : "failed";
    } catch {
      checks.migrations = "failed";
    }
    try {
      const beat = await prisma.workerHeartbeat.findFirst({ orderBy: { lastSeenAt: "desc" } });
      checks.worker = beat && Date.now() - beat.lastSeenAt.getTime() < 2 * 60_000 ? "ok" : "degraded";
    } catch {
      checks.worker = "degraded";
    }
  }
  try {
    const dir = path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_LOCAL_PATH ?? "./.data/files");
    await mkdir(dir, { recursive: true });
    const probe = path.join(dir, `.ready-${process.pid}`);
    await writeFile(probe, "ok");
    await rm(probe);
    checks.storage = "ok";
  } catch {
    checks.storage = "failed";
  }

  const failed = Object.values(checks).includes("failed");
  const degraded = Object.values(checks).includes("degraded");
  return Response.json(
    { status: failed ? "unavailable" : degraded ? "degraded" : "ok", checks },
    { status: failed ? 503 : 200, headers: { "cache-control": "no-store" } },
  );
}
