// Authorized PDF download. Workspace membership is verified per request.
import { getSession } from "@/platform/auth/session";
import { loadWorkspaceContext } from "@/modules/workspace/context";
import { getInvoiceDocument } from "@/modules/invoicing/document-service";
import { renderInvoicePdf } from "@/modules/invoicing/pdf";
import { NotFoundError } from "@/platform/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const session = await getSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const ctx = await loadWorkspaceContext(session.user.id, slug);
  if (!ctx) return new Response("Not found", { status: 404 });
  try {
    const doc = await getInvoiceDocument(ctx, id);
    const pdf = await renderInvoicePdf(doc);
    const filename = (doc.number ?? `draft-${id.slice(0, 8)}`).replace(/[^A-Za-z0-9._-]/g, "_");
    return new Response(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${filename}.pdf"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    throw error;
  }
}
