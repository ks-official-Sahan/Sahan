import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass } from "@/components/admin/ui/styles";
import { requirePermission } from "@/lib/auth/dal";
import FreshState from "@/components/admin/ui/FreshState";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = { title: "Works", robots: "noindex, nofollow, nocache" };

const COLLECTIONS = [
  {
    name: "Projects",
    href: "/admin/works/projects",
    line: "Portfolio projects, their status, links and featured flag.",
  },
  {
    name: "Experience",
    href: "/admin/works/experience",
    line: "Work history shown on the about page.",
  },
  {
    name: "Services",
    href: "/admin/works/services",
    line: "Service groups and the services inside them.",
  },
  {
    name: "Skills",
    href: "/admin/works/skills",
    line: "Skill groups and the skills inside them.",
  },
];

async function WorksPageContent() {
  await requirePermission("editCollections");

  return (
    <div className="space-y-8">
      <PageHeader title="Works" description="The portfolio content the public site reads from." />

      <div className="grid grid-cols-1 gap-4 s768:grid-cols-2">
        {COLLECTIONS.map((collection) => (
          <Link
            key={collection.href}
            href={collection.href}
            className={`${cardClass} block p-5 transition-colors hover:border-foreground/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
          >
            <h2 className="text-base font-semibold">{collection.name}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{collection.line}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function WorksPage() {
  return (
    <Suspense fallback={<PanelLoading variant="cards" />}>
      <FreshState>
        <WorksPageContent />
      </FreshState>
    </Suspense>
  );
}
