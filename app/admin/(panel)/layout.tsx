import type { Metadata } from "next";

import { cookies } from "next/headers";
import { Suspense } from "react";

import { SIDEBAR_COOKIE } from "@/components/admin/shell/sidebar-cookie";
import PanelLoading from "./loading";
import AdminShell from "@/components/admin/shell/AdminShell";
import CspRegionGuard from "@/components/admin/shell/CspRegionGuard";
import { ConfirmHost } from "@/components/admin/ui/ConfirmDialog";
import { requireUser } from "@/lib/auth/dal";

// The admin has its own title template and is never indexed. The user is read
// here to build the shell, but a layout does not re-render on navigation, so it
// is not the authorization check: each page and action calls the data access
// layer itself. `absolute` keeps the root's "| Sahan Sachintha" template off the
// fallback title.
export const metadata: Metadata = {
  title: { absolute: "Admin", template: "%s - Admin" },
  // Reset the social cards the root layout sets for the public site.
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true },
};

// The session lookup is a database read. It sits under <Suspense>, so the
// first bytes carry the frame of the panel (rail, bar, a page skeleton) instead
// of waiting on it. No data is in that frame. Access is unchanged: proxy.ts
// answers a request without a signed session cookie before anything renders,
// requireUser() below still redirects, and every page checks its own permission.
export default function PanelLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Panel>{children}</Panel>
    </Suspense>
  );
}

function ShellSkeleton() {
  return (
    <div className="admin-root min-h-dvh bg-background text-foreground">
      <div aria-hidden="true" className="fixed inset-y-0 left-0 hidden w-64 border-r border-border bg-card lg:block" />
      <div className="flex min-h-dvh flex-col lg:pl-64">
        <div aria-hidden="true" className="h-14 shrink-0 border-b border-border/70" />
        <main className="flex-1 px-4 py-6 s768:px-8 s768:py-8">
          <PanelLoading variant="title" />
        </main>
      </div>
    </div>
  );
}

async function Panel({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The account page has to render for a user who must change their password or
  // set up a strong factor, so the layout lets them in and every other page
  // enforces it (requireUser). Such a user's navigation shows only the account.
  // cookies() starts before the user lookup: a Server Action's re-render can
  // outlive its response, and a request API first called after that throws.
  const cookieStore = cookies();
  const user = await requireUser({ allowPasswordChange: true, allowMfaSetup: true });
  const collapsed = (await cookieStore).get(SIDEBAR_COOKIE)?.value === "collapsed";
  const gated = user.mustChangePassword || user.mfaSetupRequired;

  return (
    <AdminShell
      permissions={gated ? [] : user.permissions}
      user={{ name: user.name, email: user.email, role: user.role }}
      collapsed={collapsed}
    >
      <CspRegionGuard />
      <ConfirmHost />
      {/* The same boundary loading.tsx gives each page, stated here so instant
          validation sees it on every panel route. */}
      <Suspense fallback={<PanelLoading variant="title" />}>{children}</Suspense>
    </AdminShell>
  );
}
