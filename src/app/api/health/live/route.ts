// Liveness: the process is up. No dependencies, no sensitive data (OPS-001).
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok" }, { headers: { "cache-control": "no-store" } });
}
