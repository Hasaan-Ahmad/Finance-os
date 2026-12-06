import { requireWorkspace } from "@/platform/auth/session";
import { listMembers } from "@/modules/members/service";
import { invitableRoles, isRole } from "@/platform/authz/permissions";
import { isMailEnabled } from "@/platform/mail";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Button, Card, CardHeader, Notice, Table, Td, Th } from "@/components/ui/primitives";
import { changeRoleAction, inviteMemberAction, removeMemberAction, revokeInvitationAction } from "../../_actions/settings";

export const dynamic = "force-dynamic";

const ROLE_HELP: Record<string, string> = {
  owner: "Everything, including deleting the workspace",
  admin: "Settings, members, voiding invoices and payments",
  member: "Customers, invoices, payments, expenses",
  viewer: "Read-only, can export",
};

export default async function MembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const { members, invitations } = await listMembers(ctx);
  const roles = invitableRoles(ctx.role);
  const mail = isMailEnabled();
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Members" />
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Role</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const self = m.userId === ctx.userId;
              const canChange = !self && ctx.permissions.has("members.update_role") && (m.role !== "owner" || ctx.role === "owner");
              return (
                <tr key={m.id}>
                  <Td>
                    {m.user.name} {self ? <Badge className="ml-1">you</Badge> : null}
                    <span className="block text-xs text-muted">{m.user.email}</span>
                  </Td>
                  <Td>
                    {canChange ? (
                      <ActionForm action={changeRoleAction.bind(null, slug, m.id)} className="flex items-end gap-2">
                        <SelectField name="role" label="Role" defaultValue={m.role} options={roles.map((r) => ({ value: r, label: r }))} className="w-36" />
                        <SubmitButton size="sm" variant="secondary">
                          Save
                        </SubmitButton>
                      </ActionForm>
                    ) : (
                      <span className="capitalize">{m.role}</span>
                    )}
                    {isRole(m.role) ? <span className="block text-xs text-faint">{ROLE_HELP[m.role]}</span> : null}
                  </Td>
                  <Td className="text-right">
                    {self || (ctx.permissions.has("members.remove") && (m.role !== "owner" || ctx.role === "owner")) ? (
                      <ActionForm action={removeMemberAction.bind(null, slug, m.id)}>
                        <SubmitButton size="sm" variant="ghost" className="text-danger" pendingText="…">
                          {self ? "Leave" : "Remove"}
                        </SubmitButton>
                      </ActionForm>
                    ) : null}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>

      {ctx.permissions.has("members.invite") ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Pending invitations" description="Single-use links valid for 48 hours." />
            {invitations.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted">No pending invitations.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {invitations.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <div className="min-w-0">
                      <p>
                        {i.email} <Badge className="ml-1">{i.role}</Badge> {i.expired ? <Badge tone="danger">expired</Badge> : null}
                      </p>
                      {!mail ? <p className="mt-1 text-xs break-all text-muted">Share privately: {i.link}</p> : null}
                    </div>
                    <form action={revokeInvitationAction.bind(null, slug, i.id)}>
                      <Button type="submit" size="sm" variant="ghost">
                        Revoke
                      </Button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-5">
            <ActionForm action={inviteMemberAction.bind(null, slug)} className="space-y-3">
              <p className="font-medium">Invite someone</p>
              <TextField name="email" label="Email" type="email" required />
              <SelectField name="role" label="Role" defaultValue="member" options={roles.map((r) => ({ value: r, label: `${r} — ${ROLE_HELP[r]}` }))} />
              <SubmitButton>Create invitation</SubmitButton>
              {!mail ? (
                <Notice tone="warning">Email is not configured, so invitations are not emailed. Copy the link from the list and share it privately.</Notice>
              ) : null}
            </ActionForm>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
