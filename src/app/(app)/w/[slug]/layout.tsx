import type { ReactNode } from "react";
import { prisma } from "@/platform/db";
import { requireWorkspace } from "@/platform/auth/session";
import { SidebarNav, UserMenu, WorkspaceSwitcher } from "./shell";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const [memberships, user] = await Promise.all([
    prisma.member.findMany({
      where: { userId: ctx.userId },
      include: { organization: { select: { name: true, slug: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true, email: true } }),
  ]);

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-line bg-surface md:sticky md:top-0 md:h-screen md:w-60 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex h-full flex-col gap-4 p-4">
          <WorkspaceSwitcher
            current={{ name: ctx.name, slug: ctx.slug }}
            workspaces={memberships.map((m) => ({ name: m.organization.name, slug: m.organization.slug }))}
          />
          <SidebarNav slug={slug} canAudit={ctx.permissions.has("audit.read")} />
          <div className="mt-auto">
            <UserMenu name={user.name} email={user.email} role={ctx.role} />
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
