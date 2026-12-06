import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/primitives";

const TABS = [
  ["", "General"],
  ["/profile", "Business profile"],
  ["/taxes", "Taxes"],
  ["/numbering", "Numbering"],
  ["/categories", "Categories & rules"],
  ["/accounts", "Accounts"],
  ["/members", "Members"],
  ["/audit", "Audit log"],
] as const;

export default async function SettingsLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <>
      <PageHeader title="Settings" />
      <nav aria-label="Settings" className="mb-6 flex flex-wrap gap-1 border-b border-line">
        {TABS.map(([path, label]) => (
          <Link key={path} href={`/w/${slug}/settings${path}`} className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted hover:text-ink">
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </>
  );
}
