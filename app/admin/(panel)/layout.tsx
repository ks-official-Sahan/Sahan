import type { Metadata } from "next";

import { cookies } from "next/headers";

import { SIDEBAR_COOKIE } from "@/components/admin/shell/sidebar-cookie";
import AdminShell from "@/components/admin/shell/AdminShell";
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

export default async function PanelLayout({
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
      {children}
    </AdminShell>
  );
}
