import { redirect } from "next/navigation";
import { getSession } from "@/platform/auth/session";
import { prisma } from "@/platform/db";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  const membership = await prisma.member.findFirst({
    where: { userId: session.user.id },
    orderBy: { createdAt: "asc" },
    include: { organization: { select: { slug: true } } },
  });
  if (!membership) redirect("/w/new");
  redirect(`/w/${membership.organization.slug}`);
}
