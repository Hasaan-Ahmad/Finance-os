// Invoicing invariants against a real PostgreSQL 18:
// numbering (INV-09..11), immutability (INV-05/07), totals (INV-06).
import { describe, expect, it } from "vitest";
import { createTestWorkspace, prisma } from "./helpers";
import { createCustomer } from "@/modules/customers/service";
import { createTaxRate, listTaxRates, setNextNumber } from "@/modules/settings/service";
import { createDraft, deleteDraft, getInvoice, issueInvoice, updateDraft, voidInvoice } from "@/modules/invoicing/service";
import type { WorkspaceContext } from "@/modules/workspace/context";

async function draft(ctx: WorkspaceContext, customerId: string, over: Record<string, unknown> = {}) {
  return createDraft(ctx, {
    customerId,
    invoiceDate: "2026-12-01",
    dueDate: "2026-12-15",
    currency: "USD",
    discountType: "NONE",
    discountValue: "0",
    lines: [{ description: "Design work", quantity: "10", unitPrice: "100.00", taxRateIds: [] }],
    ...over,
  });
}

describe("invoicing", () => {
  it("issues INV-2026-001, stores totals and an immutable snapshot", async () => {
    const { ctx } = await createTestWorkspace();
    const customer = await createCustomer(ctx, { displayName: "Acme" });
    await createTaxRate(ctx, { name: "VAT", ratePercent: "17" });
    const [vat] = await listTaxRates(ctx);
    const id = await draft(ctx, customer.id, {
      discountType: "PERCENT",
      discountValue: "10",
      lines: [
        { description: "A", quantity: "3", unitPrice: "33.333", taxRateIds: [vat!.id] },
        { description: "B", quantity: "1", unitPrice: "50.00", taxRateIds: [] },
      ],
    });
    const result = await issueInvoice(ctx, id, 0);
    expect(result.number).toBe("INV-2026-001");
    const { invoice } = await getInvoice(ctx, id);
    expect(invoice.status).toBe("ISSUED");
    expect(invoice.total.toString()).toBe("150.3");
    expect(invoice.snapshotHash).toMatch(/^[0-9a-f]{64}$/);

    // INV-05: the database itself refuses to change an issued invoice's totals or lines.
    await expect(prisma.invoice.update({ where: { id }, data: { total: "1.00", subtotal: "1.00", taxTotal: "0", discountTotal: "0" } })).rejects.toThrow();
    await expect(prisma.invoiceLine.deleteMany({ where: { invoiceId: id } })).rejects.toThrow();
    await expect(prisma.invoice.delete({ where: { id } })).rejects.toThrow();

    // INV-07/08: changing the profile later does not change the snapshot.
    await prisma.businessProfile.update({ where: { workspaceId: ctx.workspaceId }, data: { legalName: "Renamed Ltd" } });
    const again = await getInvoice(ctx, id);
    expect((again.invoice.snapshot as { business: { legalName: string } }).business.legalName).toBe("Test Business Ltd");
  });

  it("assigns gap-free, unique numbers under concurrent issuing (NUMBER-002)", async () => {
    const { ctx } = await createTestWorkspace();
    const customer = await createCustomer(ctx, { displayName: "Concurrent Co" });
    const ids = await Promise.all(Array.from({ length: 20 }, () => draft(ctx, customer.id)));
    const results = await Promise.all(ids.map((id) => issueInvoice(ctx, id, 0)));
    const numbers = results.map((r) => r.number).sort();
    expect(numbers).toEqual(Array.from({ length: 20 }, (_, i) => `INV-2026-${String(i + 1).padStart(3, "0")}`));
  });

  it("a failed issue consumes no number; drafts can be deleted without gaps", async () => {
    const { ctx } = await createTestWorkspace();
    const customer = await createCustomer(ctx, { displayName: "Gapless" });
    await prisma.businessProfile.update({ where: { workspaceId: ctx.workspaceId }, data: { legalName: null } });
    const first = await draft(ctx, customer.id);
    await expect(issueInvoice(ctx, first, 0)).rejects.toThrow(/business profile/);
    await prisma.businessProfile.update({ where: { workspaceId: ctx.workspaceId }, data: { legalName: "Gapless Ltd" } });
    const throwaway = await draft(ctx, customer.id);
    await deleteDraft(ctx, throwaway);
    expect((await issueInvoice(ctx, first, 0)).number).toBe("INV-2026-001");
  });

  it("uses the invoice-date year and never reuses voided numbers", async () => {
    const { ctx } = await createTestWorkspace();
    const customer = await createCustomer(ctx, { displayName: "Years" });
    const a = await draft(ctx, customer.id, { invoiceDate: "2025-12-30", dueDate: "2026-01-10" });
    expect((await issueInvoice(ctx, a, 0)).number).toBe("INV-2025-001");
    const b = await draft(ctx, customer.id);
    expect((await issueInvoice(ctx, b, 0)).number).toBe("INV-2026-001");
    await voidInvoice(ctx, b, { reason: "Wrong customer" });
    const c = await draft(ctx, customer.id);
    expect((await issueInvoice(ctx, c, 0)).number).toBe("INV-2026-002");
  });

  it("rejects stale draft edits (optimistic concurrency) and editing issued invoices", async () => {
    const { ctx } = await createTestWorkspace();
    const customer = await createCustomer(ctx, { displayName: "Versions" });
    const id = await draft(ctx, customer.id);
    const payload = {
      customerId: customer.id,
      invoiceDate: "2026-12-01",
      dueDate: "2026-12-15",
      currency: "USD",
      discountType: "NONE",
      discountValue: "0",
      lines: [{ description: "Edited", quantity: "1", unitPrice: "5", taxRateIds: [] }],
    };
    await updateDraft(ctx, id, 0, payload);
    await expect(updateDraft(ctx, id, 0, payload)).rejects.toThrow(/changed by someone else/);
    await issueInvoice(ctx, id, 1);
    await expect(updateDraft(ctx, id, 2, payload)).rejects.toThrow(/Only draft/);
  });

  it("next number can only move upward", async () => {
    const { ctx } = await createTestWorkspace();
    const customer = await createCustomer(ctx, { displayName: "Start" });
    await setNextNumber(ctx, { nextValue: 100 }, "2026-12-06");
    const id = await draft(ctx, customer.id);
    expect((await issueInvoice(ctx, id, 0)).number).toBe("INV-2026-100");
    await expect(setNextNumber(ctx, { nextValue: 50 }, "2026-12-06")).rejects.toThrow(/at least 101/);
  });

  it("members cannot void; viewers cannot draft", async () => {
    const member = await createTestWorkspace({ role: "member" });
    const customer = await createCustomer(member.ctx, { displayName: "Perm" });
    const id = await draft(member.ctx, customer.id);
    await issueInvoice(member.ctx, id, 0);
    await expect(voidInvoice(member.ctx, id, { reason: "nope" })).rejects.toThrow(/permission/);
    const viewer = await createTestWorkspace({ role: "viewer" });
    await expect(draft(viewer.ctx, customer.id)).rejects.toThrow(/permission/);
  });
});
