// Append-only audit trail (Architecture §21.4). Write inside the same
// transaction as the change. Never store secrets or full financial content.
import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "./db";

export type AuditActor = { type: "USER" | "SYSTEM" | "API_CREDENTIAL"; id: string | null };

export type AuditInput = {
  workspaceId: string;
  actor: AuditActor;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  changes?: Prisma.InputJsonValue;
  requestId?: string | null;
};

export async function recordAudit(tx: Tx, input: AuditInput): Promise<void> {
  await tx.auditEvent.create({
    data: {
      workspaceId: input.workspaceId,
      actorType: input.actor.type,
      actorId: input.actor.id,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      summary: input.summary.slice(0, 500),
      changes: input.changes,
      requestId: input.requestId ?? null,
    },
  });
}

/** Transactional outbox entry (delivered by integrations in a later release). */
export async function recordOutbox(
  tx: Tx,
  input: { workspaceId: string; type: string; aggregateType: string; aggregateId: string; payload: Prisma.InputJsonValue },
): Promise<void> {
  await tx.outboxEvent.create({ data: input });
}
