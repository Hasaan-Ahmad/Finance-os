import Link from "next/link";
import { getSession } from "@/platform/auth/session";
import { prisma } from "@/platform/db";
import { Card, LinkButton } from "@/components/ui/primitives";
import { AcceptInvitationButton } from "./accept-button";

export const dynamic = "force-dynamic";

export default async function AcceptInvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const invitation = await prisma.invitation.findUnique({
    where: { id },
    include: { organization: { select: { name: true, slug: true } } },
  });
  const valid = invitation && invitation.status === "pending" && invitation.expiresAt > new Date();
  if (!invitation || !valid) {
    return (
      <Card className="p-6">
        <h1 className="text-lg font-semibold">Invitation unavailable</h1>
        <p className="mt-2 text-sm text-muted">This invitation has expired, was already used or was revoked. Ask for a new one.</p>
      </Card>
    );
  }
  const session = await getSession();
  const next = `/accept-invitation/${id}`;
  return (
    <Card className="p-6">
      <h1 className="text-lg font-semibold">Join {invitation.organization.name}</h1>
      <p className="mt-2 text-sm text-muted">
        You were invited as <strong>{invitation.role ?? "member"}</strong> using <strong>{invitation.email}</strong>.
      </p>
      {session ? (
        session.user.email.toLowerCase() === invitation.email.toLowerCase() ? (
          <div className="mt-5">
            <AcceptInvitationButton invitationId={id} slug={invitation.organization.slug} />
          </div>
        ) : (
          <p className="mt-4 text-sm text-danger">
            You are signed in as {session.user.email}. Sign in with {invitation.email} to accept this invitation.
          </p>
        )
      ) : (
        <div className="mt-5 flex gap-2">
          <LinkButton href={`/sign-in?next=${encodeURIComponent(next)}`}>Sign in</LinkButton>
          <LinkButton variant="secondary" href={`/sign-up?next=${encodeURIComponent(next)}&email=${encodeURIComponent(invitation.email)}`}>
            Create account
          </LinkButton>
        </div>
      )}
      <p className="mt-5 text-xs text-faint">
        Not expecting this? You can ignore it. <Link href="/">Go home</Link>
      </p>
    </Card>
  );
}
