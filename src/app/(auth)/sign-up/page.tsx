import type { Metadata } from "next";
import { getConfig } from "@/platform/config";
import { prisma } from "@/platform/db";
import { Card } from "@/components/ui/primitives";
import { SignUpForm } from "../auth-forms";

export const metadata: Metadata = { title: "Create account" };
export const dynamic = "force-dynamic";

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string; email?: string }> }) {
  const { next, email } = await searchParams;
  const mode = getConfig().REGISTRATION_MODE;
  const firstUser = (await prisma.user.count()) === 0;
  const viaInvitation = next?.startsWith("/accept-invitation/") ?? false;

  if (!firstUser && mode === "closed") {
    return (
      <Card className="p-6 text-sm text-muted">Registration is closed on this instance. Ask an administrator for access.</Card>
    );
  }
  if (!firstUser && mode === "invite_only" && !viaInvitation) {
    return (
      <Card className="p-6 text-sm text-muted">
        Registration is by invitation only. Ask a workspace owner or admin to invite you, then open the invitation link.
      </Card>
    );
  }
  return (
    <>
      {firstUser ? (
        <p className="mb-4 text-center text-sm text-muted">You are the first user. This account will set up the instance.</p>
      ) : null}
      <SignUpForm next={next} email={email} />
    </>
  );
}
