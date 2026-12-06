"use client";
import {
  ArrowLeftRight,
  BookOpen,
  Building2,
  ChevronsUpDown,
  FileText,
  LayoutDashboard,
  LogOut,
  PiggyBank,
  Plus,
  Receipt,
  Settings,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { authClient } from "@/platform/auth/client";
import { cn } from "@/components/ui/cn";

export function SidebarNav({ slug, canAudit }: { slug: string; canAudit: boolean }) {
  const pathname = usePathname();
  const base = `/w/${slug}`;
  const groups = [
    { items: [{ href: base, label: "Dashboard", icon: LayoutDashboard, exact: true }] },
    {
      title: "Invoicing",
      items: [
        { href: `${base}/invoices`, label: "Invoices", icon: FileText },
        { href: `${base}/payments`, label: "Payments", icon: Wallet },
        { href: `${base}/customers`, label: "Customers", icon: Users },
      ],
    },
    {
      title: "Spending",
      items: [
        { href: `${base}/expenses`, label: "Expenses", icon: Receipt },
        { href: `${base}/budgets`, label: "Budgets", icon: PiggyBank },
      ],
    },
    {
      title: "Workspace",
      items: [
        { href: `${base}/settings`, label: "Settings", icon: Settings },
        ...(canAudit ? [{ href: `${base}/settings/audit`, label: "Audit log", icon: BookOpen }] : []),
      ],
    },
  ];
  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {groups.map((group, i) => (
        <div key={i}>
          {group.title ? <p className="mb-1 px-2 text-xs font-medium uppercase tracking-wide text-faint">{group.title}</p> : null}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active =
                "exact" in item && item.exact
                  ? pathname === item.href
                  : pathname === item.href ||
                    (pathname.startsWith(`${item.href}/`) && !(item.href.endsWith("/settings") && pathname.includes("/settings/audit")));
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm",
                      active ? "bg-accent-soft font-medium text-accent" : "text-muted hover:bg-canvas hover:text-ink",
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function WorkspaceSwitcher({
  current,
  workspaces,
}: {
  current: { name: string; slug: string };
  workspaces: { name: string; slug: string }[];
}) {
  return (
    <details className="group relative">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md border border-line px-2.5 py-2 text-sm hover:bg-canvas">
        <Building2 className="h-4 w-4 text-accent" aria-hidden />
        <span className="flex-1 truncate font-medium">{current.name}</span>
        <ChevronsUpDown className="h-3.5 w-3.5 text-faint" aria-hidden />
      </summary>
      <div className="absolute z-20 mt-1 w-full rounded-md border border-line bg-surface p-1 shadow-lg">
        {workspaces.map((w) => (
          <Link
            key={w.slug}
            href={`/w/${w.slug}`}
            className={cn("block truncate rounded px-2 py-1.5 text-sm hover:bg-canvas", w.slug === current.slug && "font-medium text-accent")}
          >
            {w.name}
          </Link>
        ))}
        <Link href="/w/new" className="mt-1 flex items-center gap-1.5 border-t border-line px-2 py-1.5 text-sm text-muted hover:text-ink">
          <Plus className="h-3.5 w-3.5" aria-hidden /> New workspace
        </Link>
      </div>
    </details>
  );
}

export function UserMenu({ name, email, role }: { name: string; email: string; role: string }) {
  const router = useRouter();
  return (
    <div className="rounded-md border border-line p-2.5 text-sm">
      <p className="truncate font-medium">{name}</p>
      <p className="truncate text-xs text-faint">{email}</p>
      <p className="mt-1 text-xs text-muted">
        Role: <span className="capitalize">{role}</span>
      </p>
      <button
        type="button"
        className="mt-2 flex items-center gap-1.5 text-xs text-muted hover:text-ink"
        onClick={async () => {
          await authClient.signOut();
          router.replace("/sign-in");
        }}
      >
        <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out
      </button>
    </div>
  );
}

export function SwitchIcon() {
  return <ArrowLeftRight className="h-4 w-4" aria-hidden />;
}
