import { requireWorkspace } from "@/platform/auth/session";
import { authorize } from "@/modules/workspace/context";
import { listAuditEvents, userNames } from "@/modules/members/service";
import { Card, CardHeader, Table, Td, Th } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export default async function AuditPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  authorize(ctx, "audit.read");
  const events = await listAuditEvents(ctx, { take: 200 });
  const names = await userNames(events.map((e) => e.actorId).filter((x): x is string => !!x));
  return (
    <Card>
      <CardHeader title="Audit log" description="Append-only record of important actions. It cannot be edited or deleted." />
      <Table>
        <thead>
          <tr>
            <Th>When (UTC)</Th>
            <Th>Who</Th>
            <Th>Action</Th>
            <Th>Summary</Th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id}>
              <Td className="tabular whitespace-nowrap text-muted">{e.createdAt.toISOString().replace("T", " ").slice(0, 19)}</Td>
              <Td>{e.actorType === "USER" ? (names.get(e.actorId ?? "") ?? "Deleted user") : e.actorType.toLowerCase()}</Td>
              <Td>
                <code className="text-xs">{e.action}</code>
              </Td>
              <Td>{e.summary}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}
